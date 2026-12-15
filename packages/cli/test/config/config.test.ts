import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/io/config.js';

describe('config parsing', () => {
    it('parses JSON', () => {
        expect(parseConfig('{"width": 1200}', '/x/.config/nowline.yaml')).toEqual({ width: 1200 });
    });

    it('parses YAML', () => {
        const yaml = 'theme: dark\nwidth: 1200\n';
        expect(parseConfig(yaml, '/x/.config/nowline.yaml')).toEqual({
            theme: 'dark',
            width: 1200,
        });
    });

    it('rejects non-object roots', () => {
        expect(() => parseConfig('- a\n- b\n', '/x/.config/nowline.yaml')).toThrow(/top-level/i);
    });
});
