// Where the extension finds its config file (specs/paged-export.md D2, D9):
// the workspace folder holding the roadmap, then the user config directory;
// the user file only for a roadmap outside every folder. A `.nowlinerc`, a
// `.yml`, a file that doesn't parse and a removed key are notices with the
// CLI's text, shown once, and the config falls back to empty.

import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
    type ConfigNotice,
    type LookUpConfigOptions,
    lookUpConfig,
    NoticeOnce,
    readIgnoreConfigFile,
} from '../src/io/config-lookup.js';

let dir: string;
let home: string;
let project: string;
let source: string;

beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'nowline-config-lookup-'));
    home = path.join(dir, 'home');
    project = path.join(dir, 'repo');
    source = path.join(project, 'docs', 'plans', 'plan.nowline');
    await fs.mkdir(path.dirname(source), { recursive: true });
    await fs.mkdir(home, { recursive: true });
});

afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
});

/** The lookup with the user directory and home inside the test directory. */
function lookUp(options: Partial<LookUpConfigOptions> = {}) {
    return lookUpConfig({
        sourcePath: source,
        workspaceFolder: project,
        homedir: home,
        env: { XDG_CONFIG_HOME: path.join(home, '.config') },
        platform: 'linux',
        ...options,
    });
}

async function write(file: string, text: string): Promise<string> {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, text);
    return file;
}

const LEGACY = (file: string) =>
    `${file} is no longer read. Move its settings to .config/nowline.yaml with kebab-case keys (nowline --print-config shows them all), then delete it.`;

describe('lookUpConfig', () => {
    it('reads .config/nowline.yaml in the workspace folder, whatever the roadmap directory', async () => {
        const file = await write(path.join(project, '.config', 'nowline.yaml'), 'theme: dark\n');
        const found = await lookUp();
        expect(found).toEqual({
            config: { theme: 'dark' },
            configPath: file,
            root: project,
            notices: [],
        });
    });

    it('roots .config/nowline/config.yaml at the folder holding .config', async () => {
        const file = await write(
            path.join(project, '.config', 'nowline', 'config.yaml'),
            'asset-root: brand\n',
        );
        const found = await lookUp();
        expect(found.configPath).toBe(file);
        expect(found.root).toBe(project);
    });

    it('falls back to the user config file, rooted at its own directory', async () => {
        const userDir = path.join(home, '.config');
        const file = await write(path.join(userDir, 'nowline.yaml'), 'width: 900\n');
        const found = await lookUp();
        expect(found.config).toEqual({ width: 900 });
        expect(found.configPath).toBe(file);
        expect(found.root).toBe(path.dirname(userDir));
    });

    it('reads only the user file for a roadmap outside every workspace folder', async () => {
        // A `.config/` beside the roadmap is not a project without a folder.
        await write(path.join(path.dirname(source), '.config', 'nowline.yaml'), 'theme: dark\n');
        expect((await lookUp({ workspaceFolder: undefined })).config).toEqual({});
        const user = await write(path.join(home, '.config', 'nowline.yaml'), 'theme: green\n');
        const found = await lookUp({ workspaceFolder: undefined });
        expect(found.configPath).toBe(user);
        expect(found.config).toEqual({ theme: 'green' });
    });

    it('is empty with no file anywhere', async () => {
        expect(await lookUp()).toEqual({ config: {}, notices: [] });
    });

    it('reports both names in one directory and uses nowline/config.yaml', async () => {
        const used = await write(
            path.join(project, '.config', 'nowline', 'config.yaml'),
            'width: 800\n',
        );
        const ignored = await write(path.join(project, '.config', 'nowline.yaml'), 'width: 900\n');
        const found = await lookUp();
        expect(found.config).toEqual({ width: 800 });
        expect(found.notices).toEqual([
            { message: `${ignored} is ignored; using ${used}.`, file: used },
        ]);
    });

    describe('a problem falls back to an empty config with the CLI text', () => {
        it('a .nowlinerc above the roadmap, even beside a new file', async () => {
            await write(path.join(project, '.config', 'nowline.yaml'), 'theme: dark\n');
            const rc = await write(path.join(project, 'docs', '.nowlinerc'), 'theme: dark\n');
            expect(await lookUp()).toEqual({
                config: {},
                notices: [{ message: LEGACY(rc), file: rc }],
            });
        });

        it('a ~/.nowlinerc', async () => {
            const rc = await write(path.join(home, '.nowlinerc'), 'theme: dark\n');
            expect((await lookUp()).notices).toEqual([{ message: LEGACY(rc), file: rc }]);
        });

        it('a .yml at a searched name, opening the .yml', async () => {
            const yml = await write(path.join(project, '.config', 'nowline.yml'), 'theme: dark\n');
            const found = await lookUp();
            expect(found.config).toEqual({});
            expect(found.notices).toEqual([
                {
                    message: `${yml}: rename it to ${path.join(project, '.config', 'nowline.yaml')}; only .yaml is read.`,
                    file: yml,
                },
            ]);
        });

        it('a file that does not parse', async () => {
            const file = await write(path.join(project, '.config', 'nowline.yaml'), 'theme: [\n');
            const found = await lookUp();
            expect(found.config).toEqual({});
            expect(found.notices).toHaveLength(1);
            expect(found.notices[0]?.message).toMatch(/^Invalid YAML in /);
            expect(found.notices[0]?.file).toBe(file);
        });

        it('removed and misplaced keys, one notice each, naming the file', async () => {
            const file = await write(
                path.join(project, '.config', 'nowline.yaml'),
                'theme: dark\ndefaultFormat: pdf\npage-size: a4\npptx:\n  orientation: portrait\n',
            );
            const found = await lookUp();
            expect(found.config).toEqual({});
            expect(found.notices).toEqual([
                {
                    message: `${file}: renamed keys: defaultFormat is now format. Run nowline --print-config to see every key.`,
                    file,
                },
                { message: `${file}: page-size goes under pdf: or pptx:.`, file },
                {
                    message: `${file}: unknown key pptx: orientation. Keys under pptx: are page-size, margin, min-text-size.`,
                    file,
                },
            ]);
        });
    });
});

describe('NoticeOnce', () => {
    it('shows each distinct message once per session', () => {
        const shown: ConfigNotice[] = [];
        const notices = new NoticeOnce((notice) => shown.push(notice));
        const rc = { message: LEGACY('/repo/.nowlinerc'), file: '/repo/.nowlinerc' };
        const other = {
            message: '/repo/.config/nowline.yaml: page-size goes under pdf: or pptx:.',
        };
        // Every render reports what the lookup found; only the first shows.
        notices.report([rc]);
        notices.report([rc]);
        notices.report([rc, other]);
        notices.report([other]);
        expect(shown).toEqual([rc, other]);
    });
});

describe('readIgnoreConfigFile', () => {
    const RENAME =
        'The nowline.ignoreRcFile setting is now nowline.ignoreConfigFile. Rename it in your settings; until then the old value still applies.';

    it('is off with neither setting set, and warns about nothing', () => {
        expect(readIgnoreConfigFile({}, {})).toEqual({ ignore: false });
        expect(readIgnoreConfigFile(undefined, undefined)).toEqual({ ignore: false });
    });

    it('reads the new setting', () => {
        expect(readIgnoreConfigFile({ globalValue: true }, {})).toEqual({ ignore: true });
        expect(
            readIgnoreConfigFile({ globalValue: true, workspaceValue: false }, undefined).ignore,
        ).toBe(false);
    });

    it('honors the old setting while the new one is unset, with the rename warning', () => {
        expect(readIgnoreConfigFile({}, { globalValue: true })).toEqual({
            ignore: true,
            renameWarning: RENAME,
            oldSettingScope: 'global',
        });
        expect(readIgnoreConfigFile({}, { workspaceValue: false })).toEqual({
            ignore: false,
            renameWarning: RENAME,
            oldSettingScope: 'workspace',
        });
    });

    it('lets the new setting win, but still warns while the old one is set', () => {
        expect(
            readIgnoreConfigFile({ globalValue: false }, { workspaceFolderValue: true }),
        ).toEqual({ ignore: false, renameWarning: RENAME, oldSettingScope: 'workspaceFolder' });
    });

    it('shows the rename warning once however often the setting is read', () => {
        const shown: ConfigNotice[] = [];
        const notices = new NoticeOnce((notice) => shown.push(notice));
        for (let i = 0; i < 3; i++) {
            const setting = readIgnoreConfigFile({}, { globalValue: true });
            if (setting.renameWarning) {
                notices.report([
                    { message: setting.renameWarning, settingScope: setting.oldSettingScope },
                ]);
            }
        }
        expect(shown).toEqual([{ message: RENAME, settingScope: 'global' }]);
    });
});
