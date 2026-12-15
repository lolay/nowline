import { THEME_NAMES } from '@nowline/layout';

// Aggregated server capabilities. Used by the `get_capabilities` tool and the
// individual `list_*` projection tools. Values are hardcoded to their stable
// registry sources and must be kept in sync with:
//   - themes: THEME_NAMES, imported from @nowline/layout
//   - icons: @nowline/renderer/src/svg/icons.ts (CAPACITY_ICON_SVG keys)
//   - locales: @nowline/core/src/i18n (message bundle files)
//   - formats: @nowline/export ExportFormat union
//   - templates: @nowline/core TEMPLATE_NAMES

export interface ServerCapabilities {
    themes: readonly string[];
    icons: readonly string[];
    locales: readonly string[];
    formats: readonly string[];
    templates: readonly string[];
}

export const CAPABILITIES: ServerCapabilities = {
    themes: THEME_NAMES,
    // Built-in `capacity-icon:` vocabulary (CAPACITY_ICON_SVG keys).
    icons: ['person', 'people', 'points', 'time'],
    locales: ['en', 'fr', 'fr-CA', 'fr-FR'],
    formats: ['svg', 'png', 'pdf', 'html', 'mermaid', 'xlsx', 'pptx', 'msproj', 'json'],
    templates: ['minimal', 'teams', 'product', 'showcase'],
};
