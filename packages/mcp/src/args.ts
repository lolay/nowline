// The flags of `npx @nowline/mcp` (index.ts). Kept apart from the entry, which starts a server
// on import, so the parsing can be tested. `nowline --mcp` parses its own with Node's parseArgs;
// both take `--flag value` and `--flag=value`.

export function parseArgs(argv: string[]): {
    root?: string;
    port?: string;
    skills: boolean;
    localFiles: boolean;
    shareUrl?: string;
    help: boolean;
    version: boolean;
} {
    const args = argv.slice(2);
    let root: string | undefined;
    let port: string | undefined;
    let skills = true;
    let localFiles = true;
    let shareUrl: string | undefined;
    let help = false;
    let version = false;
    for (let i = 0; i < args.length; i++) {
        if (args[i] === '--root' && i + 1 < args.length) {
            root = args[++i];
        } else if (args[i].startsWith('--root=')) {
            // The `--flag=value` form `nowline --mcp` (Node's parseArgs) takes: an ignored one
            // would leave the file tools on the cwd instead of the root the operator named.
            root = args[i].slice('--root='.length);
        } else if (args[i] === '--port' && i + 1 < args.length) {
            port = args[++i];
        } else if (args[i].startsWith('--port=')) {
            port = args[i].slice('--port='.length);
        } else if (args[i] === '--no-skills') {
            skills = false;
        } else if (args[i] === '--no-local-files') {
            localFiles = false;
        } else if (args[i] === '--share-url') {
            // A missing value (the end, or another flag next) is an empty one, which startup
            // refuses: a typo'd deploy command must not quietly serve production links.
            shareUrl = i + 1 < args.length && !args[i + 1].startsWith('--') ? args[++i] : '';
        } else if (args[i].startsWith('--share-url=')) {
            // `nowline --mcp` (Node's parseArgs) takes this form, so this entry must too: an
            // ignored flag would serve production links, which the case above refuses to do.
            shareUrl = args[i].slice('--share-url='.length);
        } else if (args[i] === '-h' || args[i] === '--help') {
            help = true;
        } else if (args[i] === '--version' || args[i] === '-v') {
            version = true;
        }
    }
    return { root, port, skills, localFiles, shareUrl, help, version };
}
