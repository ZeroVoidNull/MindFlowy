# Plugin Development

MindFlowy plugins extend the app with toolbar actions, inspector tabs, context menu items, status bar items, commands, node badges, importers/exporters, themes, and marker groups.

> [!WARNING]
> External plugins run **with the same privileges as the app**. The `permissions` field is currently informational only and is **not enforced**.
> Only install plugins you trust. See [SECURITY.md](../SECURITY.md).

## Plugin installation directories

| Edition | Plugin directory |
|---|---|
| Desktop | `<userData>/plugins/` (accessible via **Plugin Manager → Open plugins folder**). |
| Self-hosted | `$DATA_DIR/plugins/` on the server (`/data/plugins` in Docker). Served to all clients. |
| Static web | External plugins are not supported. |

Each plugin is placed in its own subdirectory:

```
plugins/
  hello-world/
    manifest.json
    main.js
```

Restart the app (or reload the page) after adding a plugin, then enable it in the **Plugin Manager**.
External plugins are disabled by default.

## `manifest.json`

```json
{
  "id": "example.hello-world",
  "name": "Hello World",
  "version": "1.0.0",
  "description": "Adds a command, a status bar item and a context menu entry.",
  "author": "Your Name",
  "minAppVersion": "1.0.0",
  "permissions": ["workbook:read", "workbook:write", "ui:mount"],
  "entry": "main.js"
}
```

| Field | Required | Notes |
|---|---|---|
| `id` | Yes | Globally unique reverse-DNS identifier (e.g. `yourname.plugin-name`). |
| `name`, `version`, `description` | Yes | Displayed in the Plugin Manager. |
| `author`, `minAppVersion` | No | Informational metadata. |
| `permissions` | No | `workbook:read`, `workbook:write`, `ui:mount`, `codecs:register`, `markers:register`, `storage`. Informational only; not currently enforced. |
| `entry` | No | Path relative to the plugin directory; must resolve within the plugin directory. |

## Entry file format

The entry file must be **plain JavaScript (not an ES module)**. Loading behavior:

1. If the file **starts with** `export default`, that prefix is replaced with `return`.
2. The code executes as the body of `new Function('ctx', code)`.
3. If the returned value has an `activate(ctx)` method, it is invoked; if the returned value is a function, it is called with `ctx`.

Constraints:

- `export default` must be the **first statement** in the file. Use function declarations after it for helpers, since they are hoisted.
- `import` / `require` are **not** available. Bundle dependencies into a single file (e.g. with esbuild `--format=iife`) if you need them, and wrap the result to match the format above.
- `ctx` is also available as a free variable.

```js
export default {
  activate(ctx) {
    ctx.commands.register('example.hello', 'Say hello', () => {
      ctx.ui.showToast(greeting());
    });
  }
};

function greeting() {
  return 'Hello from a MindFlowy plugin!';
}
```

## The `ctx` API

The full type definitions are in [`src/core/plugins/types.ts`](../src/core/plugins/types.ts). Every `register*` call returns a `Disposable`.
Contributions are cleaned up automatically when the plugin is disabled.

### `ctx.workbook`

| Method | Description |
|---|---|
| `getWorkbook()` | Returns the full workbook (read-only). |
| `getActiveSheet()` | Returns the active sheet. `sheet.rootTopic` is the tree root. |
| `getSelectedTopicIds()` | Returns the IDs of the selected topics. |
| `mutate(reason, draft => { ... })` | Modifies the document through an Immer draft and records an undo entry under `reason`. |
| `on('change' \| 'selectionChange' \| 'sheetChange', handler)` | Subscribes to document events. |

Topic structure: `{ id, title, children?: { attached: Topic[] }, notes?, markers?, style?, ... }` (see `src/core/model/types.ts`).

### `ctx.ui`

- `registerToolbarAction({ id, label, iconSvg, tooltip?, onClick })`
- `registerInspectorTab({ id, title, render(container) => cleanup })`
- `registerContextMenuItem({ id, label, when?(topic), onClick(topic) })`
- `registerStatusBarItem({ id, text() => string, tooltip?, onClick? })`
- `showToast(message)`

### `ctx.commands`

- `register(id, title, handler, shortcut?)`: the command appears in the command palette.

### `ctx.renderer`

- `registerNodeBadge(topic => ({ text, bgColor, textColor? }) | null)`: draws a small badge on topic nodes.

### `ctx.codecs`

- `registerExporter({ id, name, ext, description, mimeType, isBinary?, export(workbook, sheet) })`
- `registerImporter({ ... })`: see `RegisteredImporter` in `src/core/io/codecRegistry.ts`.

### `ctx.markers` / `ctx.themes`

- `markers.registerGroup(group)`: adds a custom marker group.
- `themes.registerTheme(theme)`: adds a theme (`ThemeConfig`).

### `ctx.storage`

- `get(key, fallback)` / `set(key, value)`: per-plugin persistent key–value storage (async).

## Examples

- A complete external plugin: [`examples/plugins/hello-world`](../examples/plugins/hello-world)
- Built-in plugins (TypeScript, same API):
  - [`statsWidgetPlugin.ts`](../src/core/plugins/builtins/statsWidgetPlugin.ts): status bar item and command
  - [`mermaidExporterPlugin.ts`](../src/core/plugins/builtins/mermaidExporterPlugin.ts): custom exporter

## Debugging

- Desktop: open DevTools via **View → Toggle Developer Tools** (or `Cmd/Ctrl+Alt+I` in development builds). Errors thrown during `activate` appear in the console.
- Standard console logging (`console.log`, `console.error`) outputs to the renderer DevTools console.
