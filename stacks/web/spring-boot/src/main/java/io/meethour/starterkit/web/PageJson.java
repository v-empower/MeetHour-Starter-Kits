package io.meethour.starterkit.web;

import java.io.IOException;
import java.io.StringWriter;

import com.fasterxml.jackson.core.JsonFactory;
import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.core.SerializableString;
import com.fasterxml.jackson.core.io.CharacterEscapes;
import com.fasterxml.jackson.core.io.SerializedString;

import io.meethour.starterkit.kit.Json;

/** A page's #kit-data JSON, safe inside a script element (<, >, &, ' and line separators written as \\u escapes). */
public final class PageJson {

    private static final CharacterEscapes ESCAPES = new CharacterEscapes() {
        private final int[] table;

        {
            table = standardAsciiEscapesForJSON();
            for (char c : new char[] {'<', '>', '&', '\''}) {
                table[c] = ESCAPE_STANDARD;
            }
        }

        @Override
        public int[] getEscapeCodesForAscii() {
            return table;
        }

        @Override
        public SerializableString getEscapeSequence(int ch) {
            return ch == 0x2028 ? new SerializedString("\\u2028") : ch == 0x2029 ? new SerializedString("\\u2029") : null;
        }
    };

    private PageJson() {}

    public static String write(Object value) {
        try {
            StringWriter out = new StringWriter();
            JsonFactory factory = Json.MAPPER.getFactory();
            try (JsonGenerator g = factory.createGenerator(out)) {
                g.setCharacterEscapes(ESCAPES);
                Json.MAPPER.writeValue(g, value);
            }
            return out.toString();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
