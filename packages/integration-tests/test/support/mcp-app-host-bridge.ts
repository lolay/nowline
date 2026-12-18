// Browser-side host harness for MCP Apps e2e tests.
// Bundled to an IIFE and injected into Playwright pages so the official
// AppBridge + PostMessageTransport drive the widget handshake (not hand-rolled JSON-RPC).

/// <reference lib="dom" />

import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

export interface MountOptions {
    args: Record<string, unknown>;
    leanPayload: string;
    /** The tool result's `_meta`, where the strip's actions arrive. */
    resultMeta?: Record<string, unknown>;
    containerDimensions: { height?: number; maxHeight?: number; maxWidth?: number } | null;
    theme?: 'light' | 'dark';
    /** The host context's display mode; defaults to inline. */
    displayMode?: 'inline' | 'fullscreen' | 'pip';
    /** The modes the host offers; omitted means the host says nothing. */
    availableDisplayModes?: ('inline' | 'fullscreen' | 'pip')[];
    /** Advertise `downloadFile` in the host capabilities (a host that saves files). */
    downloadFile?: boolean;
    /** Answer `ui/download-file` with `isError: true`, as a host does when the user cancels. */
    refuseDownload?: boolean;
}

/** A `tools/call` the widget made through the host. */
export interface ToolCallParams {
    name: string;
    arguments?: Record<string, unknown>;
}

/** What a host context change can carry in these tests. */
export interface HostContextChange {
    displayMode?: 'inline' | 'fullscreen' | 'pip';
    containerDimensions?: { height?: number; maxHeight?: number; maxWidth?: number };
}

declare global {
    interface Window {
        __sizes: { height?: number; width?: number }[];
        __startNowlineBridge: (iframe: HTMLIFrameElement, options: MountOptions) => Promise<void>;
        __awaitNowlineBridge: () => Promise<void>;
        __setNowlineHostContext: (change: HostContextChange) => void;
        /** `ui/request-display-mode` requests the widget sent, in order. */
        __displayModeRequests: string[];
        /** `ui/open-link` requests the widget sent, in order. */
        __openedLinks: string[];
        /** The capabilities the widget declared in `ui/initialize`. */
        __appCapabilities: unknown;
        /** `tools/call` requests the widget sent, in order. */
        __toolCalls: ToolCallParams[];
        /** `ui/download-file` requests the widget sent, in order. */
        __downloads: { contents: unknown[] }[];
        /** Runs a tool on the real server; the test page supplies it (`exposeFunction`). */
        __callTool: (params: ToolCallParams) => Promise<unknown>;
    }
}

let initializedPromise: Promise<void> | undefined;
let activeBridge: AppBridge | undefined;
// AppBridge keeps no readable copy of the context it was given, and
// setHostContext replaces the whole of it, so the harness holds its own.
let currentContext: Record<string, unknown> = {};

window.__sizes = [];
window.__displayModeRequests = [];
window.__openedLinks = [];
window.__toolCalls = [];
window.__downloads = [];

window.__startNowlineBridge = async (iframe, options) => {
    window.__sizes = [];
    window.__displayModeRequests = [];
    window.__openedLinks = [];
    window.__toolCalls = [];
    window.__downloads = [];
    window.__appCapabilities = undefined;

    // AppBridge.connect() only attaches the transport when `_client` is non-null
    // (see ext-apps app-bridge.ts). A stub is enough for hand-fed tool input/result.
    const stubClient = {
        getServerCapabilities: () => ({}),
    };

    const hostContext: {
        theme: 'light' | 'dark';
        displayMode: 'inline' | 'fullscreen' | 'pip';
        availableDisplayModes?: ('inline' | 'fullscreen' | 'pip')[];
        containerDimensions?: { height?: number; maxHeight?: number; maxWidth?: number };
    } = {
        theme: options.theme ?? 'light',
        displayMode: options.displayMode ?? 'inline',
    };
    if (options.availableDisplayModes) {
        hostContext.availableDisplayModes = options.availableDisplayModes;
    }
    if (options.containerDimensions) {
        hostContext.containerDimensions = options.containerDimensions;
    }

    const bridge = new AppBridge(
        stubClient as never,
        { name: 'repro-host', version: '0.0.0' },
        {
            openLinks: {},
            serverTools: {},
            logging: {},
            ...(options.downloadFile ? { downloadFile: {} } : {}),
        },
        { hostContext },
    );

    activeBridge = bridge;
    // Grant a request for a mode the host offers: the host context follows it,
    // as a real host's does, so the widget re-lays out.
    bridge.onrequestdisplaymode = async ({ mode }) => {
        window.__displayModeRequests.push(mode);
        const offered = (currentContext.availableDisplayModes as string[] | undefined) ?? [];
        if (offered.includes(mode)) {
            window.__setNowlineHostContext({
                displayMode: mode,
                ...(mode === 'fullscreen' ? { containerDimensions: { height: 700 } } : {}),
            });
            return { mode };
        }
        return {
            mode: (currentContext.displayMode as 'inline' | 'fullscreen' | 'pip') ?? 'inline',
        };
    };
    bridge.onopenlink = async ({ url }) => {
        window.__openedLinks.push(url);
        return {};
    };
    // A tool the view calls runs on the real server, as a host proxies it.
    bridge.oncalltool = async (params) => {
        window.__toolCalls.push({
            name: params.name,
            arguments: params.arguments as Record<string, unknown> | undefined,
        });
        return (await window.__callTool(params as ToolCallParams)) as never;
    };
    // A host that saves files: it records what it was handed (its own dialog is its business).
    bridge.ondownloadfile = async ({ contents }) => {
        window.__downloads.push({ contents });
        return options.refuseDownload ? { isError: true } : {};
    };
    currentContext = { ...hostContext };
    bridge.addEventListener('sizechange', (params) => {
        window.__sizes.push(params);
        if (params.height != null) {
            iframe.style.height = `${params.height}px`;
        }
    });

    initializedPromise = new Promise<void>((resolve, reject) => {
        bridge.addEventListener('initialized', () => {
            window.__appCapabilities = bridge.getAppCapabilities();
            void bridge
                .sendToolInput({ arguments: options.args })
                .then(() =>
                    bridge.sendToolResult({
                        content: [{ type: 'text', text: options.leanPayload }],
                        ...(options.resultMeta ? { _meta: options.resultMeta } : {}),
                    }),
                )
                .then(() => resolve())
                .catch(reject);
        });
    });

    const contentWindow = iframe.contentWindow;
    if (!contentWindow) {
        throw new Error('iframe contentWindow unavailable');
    }

    const transport = new PostMessageTransport(contentWindow, contentWindow);
    await bridge.connect(transport);
};

window.__awaitNowlineBridge = async () => {
    if (!initializedPromise) {
        throw new Error('__startNowlineBridge must run before __awaitNowlineBridge');
    }
    await initializedPromise;
};

/** Push a host context change to the widget (a pane opening, fullscreen). */
window.__setNowlineHostContext = (change) => {
    if (!activeBridge) {
        throw new Error('__startNowlineBridge must run before __setNowlineHostContext');
    }
    currentContext = { ...currentContext, ...change };
    activeBridge.setHostContext(currentContext);
};
