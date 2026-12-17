// Browser-side host harness for MCP Apps e2e tests.
// Bundled to an IIFE and injected into Playwright pages so the official
// AppBridge + PostMessageTransport drive the widget handshake (not hand-rolled JSON-RPC).

/// <reference lib="dom" />

import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

export interface MountOptions {
    args: Record<string, unknown>;
    leanPayload: string;
    containerDimensions: { height?: number; maxHeight?: number; maxWidth?: number } | null;
    theme?: 'light' | 'dark';
    /** The host context's display mode; defaults to inline. */
    displayMode?: 'inline' | 'fullscreen' | 'pip';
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
    }
}

let initializedPromise: Promise<void> | undefined;
let activeBridge: AppBridge | undefined;
// AppBridge keeps no readable copy of the context it was given, and
// setHostContext replaces the whole of it, so the harness holds its own.
let currentContext: Record<string, unknown> = {};

window.__sizes = [];

window.__startNowlineBridge = async (iframe, options) => {
    window.__sizes = [];

    // AppBridge.connect() only attaches the transport when `_client` is non-null
    // (see ext-apps app-bridge.ts). A stub is enough for hand-fed tool input/result.
    const stubClient = {
        getServerCapabilities: () => ({}),
    };

    const hostContext: {
        theme: 'light' | 'dark';
        displayMode: 'inline' | 'fullscreen' | 'pip';
        containerDimensions?: { height?: number; maxHeight?: number; maxWidth?: number };
    } = {
        theme: options.theme ?? 'light',
        displayMode: options.displayMode ?? 'inline',
    };
    if (options.containerDimensions) {
        hostContext.containerDimensions = options.containerDimensions;
    }

    const bridge = new AppBridge(
        stubClient as never,
        { name: 'repro-host', version: '0.0.0' },
        { openLinks: {}, serverTools: {}, logging: {} },
        { hostContext },
    );

    activeBridge = bridge;
    currentContext = { ...hostContext };
    bridge.addEventListener('sizechange', (params) => {
        window.__sizes.push(params);
        if (params.height != null) {
            iframe.style.height = `${params.height}px`;
        }
    });

    initializedPromise = new Promise<void>((resolve, reject) => {
        bridge.addEventListener('initialized', () => {
            void bridge
                .sendToolInput({ arguments: options.args })
                .then(() =>
                    bridge.sendToolResult({
                        content: [{ type: 'text', text: options.leanPayload }],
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
