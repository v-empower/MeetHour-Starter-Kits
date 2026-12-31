# The kit folder's .env (next to docker-compose.yml), read the way docker compose reads it, so the same file works with
# and without Docker: KEY=value lines, values unquoted or in quotes, "#" starts a comment only at the start of a line or
# after a space (KIT_BRAND_PRIMARY=#0ea5e9 is a colour), spaces need no quotes (KIT_BRAND_NAME=Bright Dental).
# Values already set (the environment, docker compose) win.
module EnvFile
  KEY = /\A[A-Za-z_][A-Za-z0-9_.]*\z/

  module_function

  def parse(contents)
    contents.split(/\r\n|\n|\r/).each_with_object({}) do |raw_line, out|
      line = raw_line.strip
      next if line.empty? || line.start_with?("#")
      line = line.delete_prefix("export ").lstrip if line.start_with?("export ")
      key, eq, raw = line.partition("=")
      key = key.strip
      next if eq.empty? || !KEY.match?(key)
      out[key] = value(raw.lstrip)
    end
  end

  def value(raw)
    quote = raw[0]
    if quote == '"' || quote == "'"
      finish = raw.index(quote, 1)
      if finish
        inner = raw[1...finish]
        inner = inner.gsub("\\\\", "\0").gsub("\\n", "\n").gsub('\\"', '"').gsub("\0", "\\") if quote == '"'
        return inner
      end
    end
    raw.sub(/\s+#.*\z/m, "").rstrip
  end

  # Add the file's values that are not set yet.
  def load(path)
    return unless File.file?(path)
    parse(File.read(path, encoding: "UTF-8")).each { |key, val| ENV[key] = val unless ENV.key?(key) }
  rescue SystemCallError
    nil
  end
end
