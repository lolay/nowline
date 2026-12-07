# @nowline/share-link

Packs a Nowline roadmap into a link and unpacks it again. The whole roadmap rides in the URL fragment, so no server is involved. This is the one implementation of the share-link grammar: `@nowline/embed` and `@nowline/mcp` build links with it, and a receiving app reads them with it.

The grammar is normative in [`specs/embed.md` § Share on Nowline](../../specs/embed.md#share-on-nowline):

```
#text=base64url(zlib(utf8(source)))
#url=<https-url>
```

`#text=` wins over `#url=`.

## Build a link

```ts
import { buildShareLink, encodeText } from '@nowline/share-link';

encodeText(source);                          // '#text=eJxLz...'
buildShareLink({ source, share: true });     // 'https://free.nowline.io/open#text=eJxLz...'
buildShareLink({ source, sourceUrl: 'https://example.com/a.nowline', share: true });
// 'https://free.nowline.io/open#url=https%3A%2F%2Fexample.com%2Fa.nowline'
```

`share` takes the same values as the embed's `share` option: `true` (the default destination), a base URL string, `{ textUrl, remoteUrl }` templates, or `false` / `'none'` (returns `null`).

## Read a link

```ts
import { parseLocationHash, ShareDecodeError } from '@nowline/share-link';

try {
    const link = parseLocationHash(location.hash);
    switch (link.kind) {
        case 'text': render(link.source); break;
        case 'url': render(await (await fetch(link.url)).text()); break;
        case 'none': showShowcase(); break;
    }
} catch (err) {
    if (!(err instanceof ShareDecodeError)) throw err;
    showBrokenLinkMessage(err.code);
}
```

| Export | What it does |
|---|---|
| `encodeText(source)` | Source to `#text=<payload>`. |
| `buildShareLink(options)` | Full URL for a `share` option, or `null` when sharing is off. |
| `decodeText(payload)` | Inverse of `encodeText`. The payload may carry the `#text=` prefix or not. Throws `ShareDecodeError`. |
| `parseLocationHash(hash)` | `{ kind: 'text', source }`, `{ kind: 'url', url }` or `{ kind: 'none' }`. Leading `#` optional. A `#url=` that isn't `https:` is `none`. A malformed `#text=` throws instead of falling back to `#url=`. |
| `ShareDecodeError` | `code` is `invalid-base64url`, `invalid-zlib` or `invalid-utf8`. |
| `embedBundleUrl(tagOrVersion)` | `https://cdn.jsdelivr.net/npm/@nowline/embed@<tag>/dist/nowline.min.js`. Throws `RangeError` for a tag that could change the URL path. |
| `DEFAULT_SHARE_BASE` | `https://free.nowline.io/open`. |

## Notes

`decodeText` inflates whatever the fragment holds, and a small zlib stream can expand a lot. A receiver that cares about that should cap the length of `location.hash` it hands over.

fflate's `unzlibSync` does not verify the zlib trailer's Adler-32 checksum, so a link with only that trailer damaged decodes as if intact. Truncation and a damaged stream body are caught and throw `ShareDecodeError`.

Sync, no feature detection, same code path in browsers and Node. zlib is RFC 1950 via [fflate](https://github.com/101arrowz/fflate), byte-compatible with the browser's native `CompressionStream('deflate')`.
