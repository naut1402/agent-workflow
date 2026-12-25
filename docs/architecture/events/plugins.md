# Events — Plugins (marketplace, plugin Claude Code)

← [`README.md`](README.md)

## State chart — vòng đời plugin

```mermaid
stateDiagram-v2
  [*] --> Enabled: entity.created (install)
  Enabled --> Disabled: entity.updated (disable)
  Disabled --> Enabled: entity.updated (enable)
  Enabled --> Enabled: entity.updated (configure)
  Disabled --> Disabled: entity.updated (configure)
  Enabled --> [*]: entity.deleted (uninstall)
  Disabled --> [*]: entity.deleted (uninstall)
```

## Flow chart — thao tác ghi

```mermaid
flowchart TD
  A[POST / PUT / DELETE /api/plugins/…] --> B{Thư mục plugin ghi được?}
  B -->|Không| C[409, không emit]
  B -->|Có| D[claude plugin …]
  D -->|Lỗi| E[502, không emit]
  D -->|OK| F[audit + entity.*]
```

## Event

| Event | Entity (`payload.entity`) | Khi nào | `detail.action` |
|-------|---------------------------|---------|-----------------|
| `entity.created` | `plugin-marketplace` | Thêm marketplace | `add` |
| `entity.updated` | `plugin-marketplace` | Cập nhật marketplace | `update` |
| `entity.deleted` | `plugin-marketplace` | Xoá marketplace | `remove` |
| `entity.created` | `plugin` | Cài plugin | `install` |
| `entity.updated` | `plugin` | Bật / tắt / lưu cấu hình | `enable` / `disable` / `configure` |
| `entity.deleted` | `plugin` | Gỡ plugin | `uninstall` |

Nơi emit: `plugins/controller.ts`, sau khi CLI báo thành công. Payload là `{ entity, id, projectId: null, detail: { action } }`; `id` là tên marketplace hoặc `plugin@marketplace`.

- **Không đưa nguồn marketplace và giá trị option vào payload** — option có thể là secret, mà event đi thẳng vào `events.jsonl`.
- **Xoá marketplace gỡ luôn plugin cài từ đó** — CLI tự làm; chỉ có một event của marketplace, không có event riêng cho từng plugin.
