import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    ConfigFileError,
    configRoot,
    findConfig,
    findLegacyRc,
    userConfigDir,
    userConfigFile,
} from '../src/index.js';

// specs/paged-export.md D2. A stub filesystem keyed by absolute paths, built
// with path.resolve / path.join so the keys match on every OS.

const REPO = path.resolve('/repo');
const HOME = path.resolve('/home/u');
const USER = path.join(HOME, '.config');

function fsWith(files: Record<string, string>) {
    return {
        readFile: async (p: string) => {
            if (p in files) return files[p];
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        },
        fileExists: async (p: string) => p in files,
    };
}

function find(files: Record<string, string>, extra: { explicit?: string; cwd?: string } = {}) {
    return findConfig({
        cwd: extra.cwd ?? REPO,
        explicit: extra.explicit,
        env: {},
        homedir: HOME,
        platform: 'linux',
        ...fsWith(files),
    });
}

describe('findConfig: lookup order', () => {
    const projectDir = path.join(REPO, '.config', 'nowline', 'config.yaml');
    const projectFlat = path.join(REPO, '.config', 'nowline.yaml');
    const userDir = path.join(USER, 'nowline', 'config.yaml');
    const userFlat = path.join(USER, 'nowline.yaml');

    it('returns an empty config when nothing is found', async () => {
        expect(await find({})).toEqual({ config: {}, shadowed: [], warnings: [] });
    });

    it('reads .config/nowline.yaml in the working directory, with the repo as root', async () => {
        const found = await find({ [projectFlat]: 'theme: dark\n' });
        expect(found).toEqual({
            config: { theme: 'dark' },
            path: projectFlat,
            root: REPO,
            shadowed: [],
            warnings: [],
        });
    });

    it('prefers .config/nowline/config.yaml and warns that nowline.yaml is ignored', async () => {
        const found = await find({
            [projectDir]: 'theme: dark\n',
            [projectFlat]: 'theme: light\n',
        });
        expect(found.path).toBe(projectDir);
        expect(found.root).toBe(REPO);
        expect(found.config).toEqual({ theme: 'dark' });
        expect(found.shadowed).toEqual([projectFlat]);
        expect(found.warnings).toEqual([`${projectFlat} is ignored; using ${projectDir}.`]);
    });

    it('falls back to the user directory, in the same name order', async () => {
        const found = await find({ [userFlat]: 'width: 900\n', [userDir]: 'width: 800\n' });
        expect(found.path).toBe(userDir);
        expect(found.root).toBe(HOME);
        expect(found.config).toEqual({ width: 800 });
        expect(found.warnings).toHaveLength(1);
    });

    it('lets a project file win and lists the user file as shadowed, without a warning', async () => {
        const found = await find({ [projectFlat]: 'width: 700\n', [userDir]: 'width: 800\n' });
        expect(found.path).toBe(projectFlat);
        expect(found.shadowed).toEqual([userDir]);
        expect(found.warnings).toEqual([]);
    });

    it('ignores the input file directory and parents: only the working directory counts', async () => {
        const nested = path.join(REPO, 'docs', '.config', 'nowline.yaml');
        expect((await find({ [nested]: 'theme: dark\n' })).path).toBeUndefined();
        expect(
            (await find({ [nested]: 'theme: dark\n' }, { cwd: path.join(REPO, 'docs') })).path,
        ).toBe(nested);
    });
});

describe('findConfig: project: false', () => {
    it('reads the user file only', async () => {
        const user = path.join(USER, 'nowline.yaml');
        const project = path.join(REPO, '.config', 'nowline.yaml');
        const found = await findConfig({
            cwd: REPO,
            project: false,
            env: {},
            homedir: HOME,
            platform: 'linux',
            ...fsWith({ [project]: 'theme: dark\n', [user]: 'theme: light\n' }),
        });
        expect(found.path).toBe(user);
        expect(found.shadowed).toEqual([]);
    });
});

describe('findConfig: --config', () => {
    it('reads only the named file, relative to the working directory', async () => {
        const ci = path.join(REPO, 'ci.yaml');
        const found = await find(
            {
                [ci]: 'theme: grayscale\n',
                [path.join(REPO, '.config', 'nowline.yaml')]: 'theme: dark\n',
            },
            { explicit: 'ci.yaml' },
        );
        expect(found).toEqual({
            config: { theme: 'grayscale' },
            path: ci,
            root: REPO,
            shadowed: [],
            warnings: [],
        });
    });

    it('is an error when the file does not exist', async () => {
        await expect(find({}, { explicit: 'missing.yaml' })).rejects.toThrow(
            new ConfigFileError('--config missing.yaml: no such file.'),
        );
    });
});

describe('findConfig: errors', () => {
    it('rejects a .yml at a searched name, naming the .yaml path, even beside a .yaml', async () => {
        const yml = path.join(REPO, '.config', 'nowline.yml');
        const yaml = path.join(REPO, '.config', 'nowline.yaml');
        await expect(find({ [yml]: '', [yaml]: '' })).rejects.toThrow(
            `${yml}: rename it to ${yaml}; only .yaml is read.`,
        );
        const nested = path.join(REPO, '.config', 'nowline', 'config.yml');
        await expect(find({ [nested]: '' })).rejects.toThrow(
            /config\.yml: rename it to .*config\.yaml/,
        );
    });

    it('reports a file that does not parse, naming it', async () => {
        const file = path.join(REPO, '.config', 'nowline.yaml');
        await expect(find({ [file]: 'theme: [dark\n' })).rejects.toThrow(ConfigFileError);
        await expect(find({ [file]: 'theme: [dark\n' })).rejects.toThrow(file);
    });
});

describe('the user config directory', () => {
    it('is $XDG_CONFIG_HOME when absolute, else ~/.config', () => {
        const xdg = path.resolve('/xdg');
        expect(
            userConfigDir({ env: { XDG_CONFIG_HOME: xdg }, homedir: HOME, platform: 'linux' }),
        ).toBe(xdg);
        expect(
            userConfigDir({ env: { XDG_CONFIG_HOME: 'rel' }, homedir: HOME, platform: 'darwin' }),
        ).toBe(USER);
        expect(userConfigDir({ env: {}, homedir: HOME, platform: 'linux' })).toBe(USER);
    });

    it('is %APPDATA% on Windows', () => {
        expect(
            userConfigDir({
                env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' },
                homedir: 'C:\\Users\\u',
                platform: 'win32',
            }),
        ).toBe('C:\\Users\\u\\AppData\\Roaming');
        expect(
            userConfigFile({
                env: { APPDATA: 'C:\\Users\\u\\AppData\\Roaming' },
                homedir: 'C:\\Users\\u',
                platform: 'win32',
            }),
        ).toBe('C:\\Users\\u\\AppData\\Roaming\\nowline\\config.yaml');
    });

    it('holds nowline/config.yaml, the file --init-config writes by default', () => {
        expect(userConfigFile({ env: {}, homedir: HOME, platform: 'linux' })).toBe(
            path.join(USER, 'nowline', 'config.yaml'),
        );
    });
});

describe('configRoot', () => {
    it('is the directory holding .config, for both names, else the file directory', () => {
        expect(configRoot(path.join(REPO, '.config', 'nowline.yaml'))).toBe(REPO);
        expect(configRoot(path.join(REPO, '.config', 'nowline', 'config.yaml'))).toBe(REPO);
        expect(configRoot(path.join(REPO, 'ci', 'nowline.yaml'))).toBe(path.join(REPO, 'ci'));
    });
});

describe('findLegacyRc', () => {
    it('finds a .nowlinerc where the old walk would have, or in the home directory', async () => {
        const rc = path.join(REPO, '.nowlinerc');
        const start = path.join(REPO, 'roadmaps', 'team');
        expect(
            await findLegacyRc({ startDir: start, homedir: HOME, ...fsWith({ [rc]: '' }) }),
        ).toBe(rc);
        const homeRc = path.join(HOME, '.nowlinerc');
        expect(
            await findLegacyRc({ startDir: start, homedir: HOME, ...fsWith({ [homeRc]: '' }) }),
        ).toBe(homeRc);
        expect(
            await findLegacyRc({ startDir: start, homedir: HOME, ...fsWith({}) }),
        ).toBeUndefined();
    });
});
