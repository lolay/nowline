import { describe, expect, it } from 'vitest';
import { parseArgv } from '../../src/cli/args.js';
import { CliError, ExitCode } from '../../src/io/exit-codes.js';

describe('parseArgv — modes', () => {
    it('empty argv resolves to help mode', () => {
        const r = parseArgv([]);
        expect(r.mode).toBe('help');
    });

    it('--help short-circuits to help', () => {
        const r = parseArgv(['--help']);
        expect(r.mode).toBe('help');
    });

    it('--version resolves to version', () => {
        const r = parseArgv(['--version']);
        expect(r.mode).toBe('version');
    });

    it('-V is a short alias for --version', () => {
        const r = parseArgv(['-V']);
        expect(r.mode).toBe('version');
    });

    it('default mode for a positional is render', () => {
        const r = parseArgv(['foo.nowline']);
        expect(r.mode).toBe('render');
        expect(r.positional).toBe('foo.nowline');
    });

    it('--serve resolves to serve mode', () => {
        const r = parseArgv(['--serve', 'foo.nowline']);
        expect(r.mode).toBe('serve');
        expect(r.positional).toBe('foo.nowline');
    });

    it('--init resolves to init mode (positional optional)', () => {
        const r1 = parseArgv(['--init']);
        expect(r1.mode).toBe('init');
        expect(r1.positional).toBeUndefined();

        const r2 = parseArgv(['--init', 'my-project']);
        expect(r2.mode).toBe('init');
        expect(r2.positional).toBe('my-project');
    });
});

describe('parseArgv — flags and short aliases', () => {
    it('-f maps to format', () => {
        expect(parseArgv(['foo.nowline', '-f', 'pdf']).format).toBe('pdf');
        expect(parseArgv(['foo.nowline', '--format', 'pdf']).format).toBe('pdf');
    });

    it('-o maps to output', () => {
        expect(parseArgv(['foo.nowline', '-o', 'bar.pdf']).output).toBe('bar.pdf');
        expect(parseArgv(['foo.nowline', '-o', '-']).output).toBe('-');
    });

    it('-n is short for --dry-run', () => {
        expect(parseArgv(['foo.nowline', '-n']).dryRun).toBe(true);
        expect(parseArgv(['foo.nowline', '--dry-run']).dryRun).toBe(true);
    });

    it('-t maps to theme', () => {
        expect(parseArgv(['foo.nowline', '-t', 'dark']).theme).toBe('dark');
    });

    it('-s maps to scale, -w maps to width', () => {
        expect(parseArgv(['foo.nowline', '-s', '2']).scale).toBe('2');
        expect(parseArgv(['foo.nowline', '-w', '1600']).width).toBe('1600');
    });

    it('--non-working maps to nonWorking, and unset stays undefined', () => {
        expect(parseArgv(['foo.nowline', '--non-working', 'show']).nonWorking).toBe('show');
        expect(parseArgv(['foo.nowline', '--non-working=hide']).nonWorking).toBe('hide');
        expect(parseArgv(['foo.nowline']).nonWorking).toBeUndefined();
    });

    it('--background maps to background, and unset stays undefined', () => {
        expect(parseArgv(['foo.nowline', '--background', 'none']).background).toBe('none');
        expect(parseArgv(['foo.nowline', '--background=theme']).background).toBe('theme');
        expect(parseArgv(['foo.nowline']).background).toBeUndefined();
    });

    it('--include-root and --no-includes map to includeRoot and noIncludes', () => {
        const rooted = parseArgv(['-', '--include-root', 'roadmaps']);
        expect(rooted.includeRoot).toBe('roadmaps');
        expect(rooted.noIncludes).toBe(false);
        const off = parseArgv(['-', '--no-includes']);
        expect(off.includeRoot).toBeUndefined();
        expect(off.noIncludes).toBe(true);
    });

    it('-v is verbose, -q is quiet, -V is version', () => {
        expect(parseArgv(['foo.nowline', '-v']).logLevel).toBe('verbose');
        expect(parseArgv(['foo.nowline', '-q']).logLevel).toBe('quiet');
        expect(parseArgv(['-V']).mode).toBe('version');
    });
});

describe('parseArgv — mutual exclusivity', () => {
    it('--verbose and --quiet are mutually exclusive', () => {
        try {
            parseArgv(['foo.nowline', '-v', '-q']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
            expect((err as CliError).exitCode).toBe(ExitCode.InputError);
            expect((err as CliError).message).toMatch(/verbose.*quiet|quiet.*verbose/i);
        }
    });

    it('--no-includes and --include-root are mutually exclusive', () => {
        try {
            parseArgv(['-', '--no-includes', '--include-root', '.']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
            expect((err as CliError).exitCode).toBe(ExitCode.InputError);
            expect((err as CliError).message).toBe(
                'nowline: --no-includes and --include-root are mutually exclusive.',
            );
        }
    });

    it('--serve and --init are mutually exclusive', () => {
        try {
            parseArgv(['--serve', '--init']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
            expect((err as CliError).exitCode).toBe(ExitCode.InputError);
        }
    });

    it('--dry-run cannot combine with --serve', () => {
        try {
            parseArgv(['--serve', '--dry-run', 'foo.nowline']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
        }
    });

    it('--dry-run cannot combine with --init', () => {
        try {
            parseArgv(['--init', '--dry-run']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
        }
    });
});

describe('parseArgv — locale', () => {
    it('--locale populates `locale`', () => {
        expect(parseArgv(['foo.nowline', '--locale', 'fr-CA']).locale).toBe('fr-CA');
    });

    it('omitting --locale leaves locale undefined (env-var fallback happens in render)', () => {
        expect(parseArgv(['foo.nowline']).locale).toBeUndefined();
    });
});

describe('parseArgv — now-line flag', () => {
    it('--now <date> populates `now`', () => {
        const r = parseArgv(['foo.nowline', '--now', '2026-04-29']);
        expect(r.now).toBe('2026-04-29');
    });

    it('--now - populates `now` with the literal "-" sentinel', () => {
        const r = parseArgv(['foo.nowline', '--now', '-']);
        expect(r.now).toBe('-');
    });

    it('omitting --now leaves now undefined (default-to-today happens downstream)', () => {
        const r = parseArgv(['foo.nowline']);
        expect(r.now).toBeUndefined();
    });
});

describe('parseArgv — usage errors', () => {
    it('unknown flag exits with InputError', () => {
        try {
            parseArgv(['foo.nowline', '--nonsense']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
            expect((err as CliError).exitCode).toBe(ExitCode.InputError);
        }
    });

    it('extra positionals are rejected', () => {
        try {
            parseArgv(['foo.nowline', 'bar.nowline']);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
            expect((err as CliError).exitCode).toBe(ExitCode.InputError);
        }
    });
});

describe('parseArgv — MCP install', () => {
    it('--mcp-install and --mcp-uninstall are modes; the positional is the client', () => {
        const install = parseArgv(['--mcp-install', 'cursor']);
        expect(install.mode).toBe('mcp-install');
        expect(install.positional).toBe('cursor');
        expect(parseArgv(['--mcp-uninstall']).mode).toBe('mcp-uninstall');
    });

    it('accepts --dry-run, --scope, --server, and --root', () => {
        const r = parseArgv([
            '--mcp-install',
            '-n',
            '--scope',
            'project',
            '--server',
            'npx',
            '--root',
            'docs',
        ]);
        expect(r).toMatchObject({ dryRun: true, scope: 'project', server: 'npx', root: 'docs' });
    });

    it('--no-skills is off unless given', () => {
        expect(parseArgv(['--mcp']).noSkills).toBe(false);
        expect(parseArgv(['--mcp', '--no-skills']).noSkills).toBe(true);
    });

    it('--no-local-files is off unless given', () => {
        expect(parseArgv(['--mcp']).noLocalFiles).toBe(false);
        expect(parseArgv(['--mcp', '--no-local-files']).noLocalFiles).toBe(true);
    });

    it('--share-url carries its value, and is undefined when omitted', () => {
        expect(parseArgv(['--mcp']).shareUrl).toBeUndefined();
        expect(
            parseArgv(['--mcp', '--share-url', 'https://app.example.test/open#text={text}'])
                .shareUrl,
        ).toBe('https://app.example.test/open#text={text}');
    });

    it('leaves --scope and --server undefined when omitted', () => {
        const r = parseArgv(['--mcp-install']);
        expect(r.scope).toBeUndefined();
        expect(r.server).toBeUndefined();
    });

    it.each([
        [['--mcp-install', '--scope', 'global'], /--scope "global"/],
        [['--mcp-install', '--server', 'docker'], /--server "docker"/],
        [['--mcp-install', '--mcp'], /mutually exclusive/],
        [['--mcp-install', '--mcp-uninstall'], /mutually exclusive/],
        [['--mcp', '--dry-run'], /--dry-run cannot be combined with --mcp/],
    ])('rejects %j', (argv, message) => {
        try {
            parseArgv(argv);
            expect.fail('should have thrown');
        } catch (err) {
            expect(err).toBeInstanceOf(CliError);
            expect((err as CliError).exitCode).toBe(ExitCode.InputError);
            expect((err as CliError).message).toMatch(message);
        }
    });
});
