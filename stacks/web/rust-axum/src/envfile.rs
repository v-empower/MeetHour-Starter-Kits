//! The kit folder's `.env` (next to `docker-compose.yml`), read the way docker compose reads it, so the same file works
//! with and without Docker: `KEY=value` lines, values unquoted or in quotes, `#` starts a comment only at the start of a
//! line or after a space (`KIT_BRAND_PRIMARY=#0ea5e9` is a colour), spaces need no quotes (`KIT_BRAND_NAME=Bright Dental`).

use std::collections::HashMap;
use std::path::Path;

/// This app's own `.env`, then the kit folder's `.env` (only when `docker-compose.yml` is next to it), under the
/// values already in `env` (the process environment, docker compose): those win.
pub fn load_env_files(root: &Path, env: &mut HashMap<String, String>) {
    let mut files = vec![root.join(".env")];
    if let Some(parent) = root.parent()
        && parent.join("docker-compose.yml").exists()
    {
        files.push(parent.join(".env"));
    }
    for file in files {
        if let Ok(contents) = std::fs::read_to_string(file) {
            for (key, value) in parse_env(&contents) {
                env.entry(key).or_insert(value);
            }
        }
    }
}

/// `KEY=value` lines.
pub fn parse_env(contents: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for line in contents.lines() {
        let mut line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(rest) = line.strip_prefix("export ") {
            line = rest.trim_start();
        }
        let Some((key, raw)) = line.split_once('=') else { continue };
        let key = key.trim();
        let valid = key.chars().next().is_some_and(|c| c.is_ascii_alphabetic() || c == '_')
            && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.');
        if valid {
            out.push((key.to_string(), env_value(raw.trim_start())));
        }
    }
    out
}

fn env_value(raw: &str) -> String {
    // 'single quotes': as written. "double quotes": \n, \" and \\ are read as a line break, a quote and a backslash.
    if let Some(rest) = raw.strip_prefix('\'')
        && let Some(end) = rest.find('\'')
    {
        return rest[..end].to_string();
    }
    if let Some(rest) = raw.strip_prefix('"') {
        let mut out = String::new();
        let mut chars = rest.chars();
        while let Some(c) = chars.next() {
            match c {
                '"' => return out,
                '\\' => match chars.next() {
                    Some('n') => out.push('\n'),
                    Some(q @ ('"' | '\\')) => out.push(q),
                    Some(other) => out.extend(['\\', other]),
                    None => out.push('\\'),
                },
                c => out.push(c),
            }
        }
    }
    // An unquoted value ends at " #" (a comment after a space).
    let mut value = raw;
    if let Some(at) =
        raw.char_indices().find(|&(i, c)| c == '#' && i > 0 && raw[..i].ends_with([' ', '\t'])).map(|(i, _)| i)
    {
        value = &raw[..at];
    }
    value.trim_end().to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_env_files_like_docker_compose() {
        let parsed: HashMap<_, _> = parse_env(
            "# comment\nKIT_THEME=dental\nKIT_BRAND_PRIMARY=#0ea5e9\nKIT_BRAND_NAME=Bright Dental # the name\n\
             export KIT_USE_CASE=classroom\nQUOTED=\"a \\\"b\\\" #c\"\nLINES=\"line\\nnext\"\nSINGLE='x # y'\nEMPTY=\nnot a line\n1BAD=x\n",
        )
        .into_iter()
        .collect();
        assert_eq!(parsed["KIT_THEME"], "dental");
        assert_eq!(parsed["KIT_BRAND_PRIMARY"], "#0ea5e9");
        assert_eq!(parsed["KIT_BRAND_NAME"], "Bright Dental");
        assert_eq!(parsed["KIT_USE_CASE"], "classroom");
        assert_eq!(parsed["QUOTED"], "a \"b\" #c");
        assert_eq!(parsed["LINES"], "line\nnext");
        assert_eq!(parsed["SINGLE"], "x # y");
        assert_eq!(parsed["EMPTY"], "");
        assert!(!parsed.contains_key("1BAD"));
    }

    #[test]
    fn values_already_set_win_and_the_kit_folder_env_needs_docker_compose() {
        let dir = tempfile::tempdir().unwrap();
        let web = dir.path().join("web");
        std::fs::create_dir(&web).unwrap();
        std::fs::write(web.join(".env"), "A=web\n").unwrap();
        std::fs::write(dir.path().join(".env"), "A=kit\nB=kit\nC=kit\n").unwrap();
        let mut env = HashMap::from([("C".to_string(), "process".to_string())]);
        load_env_files(&web, &mut env);
        assert_eq!((env.get("A").map(String::as_str), env.get("B")), (Some("web"), None));
        std::fs::write(dir.path().join("docker-compose.yml"), "services: {}\n").unwrap();
        load_env_files(&web, &mut env);
        assert_eq!((env["A"].as_str(), env["B"].as_str(), env["C"].as_str()), ("web", "kit", "process"));
    }
}
