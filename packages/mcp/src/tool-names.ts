// Deprecated tool-name aliases.
//
// m4.17 renamed every tool to snake_case `verb_noun` (specs/mcp-tool-names.md).
// For one minor release the old name is still registered next to the new one,
// with the same handler, schemas and annotations, so prompts and allowlists
// such as `mcp__nowline__render` keep working. The next minor deletes this
// file, the `withDeprecatedAliases` call in server.ts, and the alias cases in
// test/tool-names.test.ts.

import type { McpServer } from '@modelcontextprotocol/server';

/** New tool name -> the name it replaced. */
export const DEPRECATED_ALIASES: Readonly<Record<string, string>> = {
    validate_roadmap: 'validate',
    render_roadmap: 'render',
    export_roadmap: 'export',
    convert_roadmap: 'convert',
    get_capabilities: 'capabilities',
    list_themes: 'list-themes',
    list_icons: 'list-icons',
    list_locales: 'list-locales',
    list_formats: 'list-formats',
    list_templates: 'list-templates',
    get_reference: 'reference',
    get_examples: 'examples',
    get_schema: 'schema',
    share_roadmap: 'share',
    list_roadmaps: 'list',
    read_roadmap: 'read',
    create_roadmap: 'create',
    update_roadmap: 'update',
    delete_roadmap: 'delete',
};

/** The description an alias carries: nothing but the pointer, to keep `tools/list` small. */
export function deprecatedAliasDescription(newName: string): string {
    return `Deprecated: use ${newName}. Removed in the next minor release.`;
}

type RegisterToolFn = (name: string, config: { description?: string }, handler: unknown) => unknown;

/**
 * A `registerTool` that also registers each tool's deprecated alias.
 *
 * It returns the slice of `McpServer` that `registerTool` and the MCP Apps
 * `registerAppTool` take, so the render tool's alias comes through with its
 * `_meta.ui.resourceUri` intact, because `registerAppTool` adds that before it
 * calls this.
 */
export function withDeprecatedAliases(server: McpServer): Pick<McpServer, 'registerTool'> {
    const raw = server.registerTool as unknown as RegisterToolFn;
    const registerTool: RegisterToolFn = (name, config, handler) => {
        const registered = raw.call(server, name, config, handler);
        const alias = DEPRECATED_ALIASES[name];
        if (alias) {
            raw.call(
                server,
                alias,
                { ...config, description: deprecatedAliasDescription(name) },
                handler,
            );
        }
        return registered;
    };
    return { registerTool: registerTool as unknown as McpServer['registerTool'] };
}
