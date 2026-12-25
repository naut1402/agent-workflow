# Testing — chọn runner, phạm vi chạy, danh mục suite

Quy ước test **hiện hành**. Coverage ưu tiên cao: mỗi module refactor phải kèm test.

> [!CAUTION]
> <span style="color:#e5534b">🚫 Không sửa root [`README.md`](../../README.md) — ở bất kỳ bước nào. Cần đổi thì ghi đề xuất vào `docs/todo/<issue>/<task-id>.md` (**Loại nợ:** `readme`) để người duyệt tự sửa. Tài liệu chi tiết viết vào `docs/<chủ đề>/`. Nguyên văn: [`git-pr.md`](git-pr.md) §7.2.2.</span>

---

## 1. Runner & phạm vi

| Tầng | Runner | Phạm vi | Lệnh |
|------|--------|---------|------|
| Unit/integration backend | **bun test** | `src/backend/**` (http/registry), `src/features/**/business/**`, `mcp/**` | `bun run test` |
| Unit frontend | **vitest** (jsdom) | `src/**` (features, core, configs) | `bun run test:fe` |
| E2E | **@playwright/test** | full stack: server thật + fixture `.dev-team-agent/` + browser | `bun run test:e2e` |

`bun run test:all` chạy tuần tự: typecheck → lint → bun test → vitest → playwright.

Test nằm cùng branch với code: `tests/` (unit) và `test-e2e/` (E2E). CI chạy ở đâu, khi nào: §3.1.

---

## 2. Vòng lặp local — chạy theo phạm vi

Full suite là việc của CI: mọi PR chạy đủ unit test ở workflow `CI`, E2E chạy ở PR vào `main` (§3.1). Ở local dùng:

```bash
bun run test:scope                                # suy ra phạm vi từ thay đổi chưa commit
bun run test:scope --base origin/dev/1.1.2/main   # + các commit trên nhánh
bun run test:scope src/features/automations       # ép phạm vi theo path/thư mục
bun run test:scope --list                         # chỉ in ra sẽ chạy gì
```

Script dựng đồ thị import của `src/` + `mcp/` + `tests/` rồi chọn mọi test file **đi tới được** file đã đổi (transitive), tách sẵn theo runner. Nó cố tình chọn rộng hơn là hẹp.

### 2.1 Blind spot phải tự biết

Trong các trường hợp này chạy full trước khi push:

- **Nạp động** — `apiServer.ts` quét `features/<name>/api.ts` lúc chạy, không có cạnh import nào. Thêm điểm nạp động khác thì phải khai báo trong `.github/scripts/test-scope.ts`.
- **Không đi qua import** — fixture, file JSON/YAML, snapshot, biến môi trường, dữ liệu trong `test-e2e/fixtures/`.
- **Đổi hạ tầng** (`package.json`, `vitest.config.ts`, `tsconfig.json`, `bun.lock`) — script tự nhận ra và chạy full.

### 2.2 Xanh local vẫn có thể đỏ CI

- **Chọn hẹp chỉ giảm thời gian, không giảm trách nhiệm** — môi trường CI khác máy dev (plugin cài sẵn, `/opt/bundled-plugins`, `~/.claude/…`, browser cho e2e).
- **`bun run test:scope` chọn ra 0 file KHÔNG có nghĩa "đã xanh"** — nó nghĩa là "chỗ này chưa ai test".
- **Test đụng filesystem / registry / agent / plugin** — chạy thêm một lượt với env đã tước (`HOME` rỗng, biến plugin trỏ path không tồn tại) trước khi tin là xanh.

### 2.3 Resolve agent template khi chạy local

Repo **không** còn thư mục `plugins/` ở root — bản agent template chỉ là tài liệu, đặt ở `docs/template/agents/`.

`resolveAgentFilePath` (`src/features/runner/business/agentResolver.ts`) tìm agent theo thứ tự:

1. `<projectRoot>/plugins/<plugin>/agents/`
2. `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/agents/`
3. `DEV_TEAM_BUNDLED_PLUGINS` — biến trỏ tới thư mục **chứa** `<plugin>/agents/*.md`
4. `/opt/bundled-plugins`

- **Cache đứng TRƯỚC biến env** — đặt `DEV_TEAM_BUNDLED_PLUGINS` **không** thắng được bản cache cũ. Muốn bản mới thắng thì phải cập nhật hoặc xoá entry trong `~/.claude/plugins/cache/`.
- **Docker không bị ảnh hưởng** — `docker/Dockerfile` copy `docs/template/agents` vào `/opt/bundled-plugins`.

### 2.4 Chạy test trong container dashboard

- **Image có sẵn `bun` + `node`** (Node 24 — `vitest` / `eslint` / `vue-tsc` là script `#!/usr/bin/env node`).
- **`cd /data/project/<repo>` rồi chạy đúng lệnh ở bảng §1** — `bun test` / `vitest` không cần thêm biến môi trường; riêng **E2E cần một bước dựng thư viện hệ thống một lần**, xem §2.5.
- **`node_modules` lấy từ repo mount**, không dùng `/app/node_modules`.

### 2.5 E2E trên máy không có root

- **Chromium của Playwright cần một loạt shared library** (glib, nss, x11, gbm, …) **và ít nhất một font** — container dashboard không có cái nào, cũng không có `sudo` nên `npx playwright install-deps` (đường chuẩn, cần root) không dùng được.
- **Chạy một lần cho mỗi máy**: `bun run e2e:sysdeps`. Script tải browser + `.deb` của các lib đó vào `~/.cache/pw-sysdeps` (~375 MB sau khi giải), tự kiểm chứng bằng `ldd`; in `OK — prefix: …` là xong. Chạy lại lần sau thoát nhanh, không tải lại. Đổi chỗ prefix bằng `PW_SYSDEPS_PREFIX`.
- **Sau đó `bun run test:e2e` chạy bình thường** — `playwright.config.ts` tự phát hiện prefix và trỏ `LD_LIBRARY_PATH` + `XDG_DATA_DIRS` cho **riêng tiến trình browser** (không đụng env của `webServer`). Không có prefix thì khối đó là no-op, nên CI và máy đã cài đủ lib bằng root hành xử không đổi.
- **Tắt hẳn đường prefix** (máy đã cài đủ lib bằng root, hoặc nghi prefix cũ gây lỗi loader): `PW_SYSDEPS_PREFIX=/nonexistent bun run test:e2e`.
- **Cạm bẫy phải biết** — thiếu font thì chrome **vẫn chạy** nhưng mọi text render ra bề rộng 0px, Playwright coi phần tử bounding-box rỗng là "không visible" ⇒ đỏ hàng loạt với message `not visible` / `timeout waiting for locator`. Thấy triệu chứng đó thì chạy lại `bun run e2e:sysdeps` và kiểm `ls ~/.cache/pw-sysdeps/usr/share/fonts` **trước** khi nghi ngờ code.
- **CI không đi đường này** — workflow cài bằng root qua `playwright install --with-deps chromium`.

---

## 3. Layout test — gom vào `tests/` + `test-e2e/`

- **Unit test mirror cây source trong `tests/`** — không co-locate cạnh source.
- **Runner theo path** — khai trong `tests/runners.json` (khoá `bunTest`); phần còn lại dưới `tests/src/**` là vitest. Đây là **nguồn sự thật duy nhất**: cả `bun run test` và `bun run test:scope` đọc file này, nên thêm một thư mục test chỉ khai một chỗ.
- **Script tooling của repo** (`.github/scripts/`) có test riêng ở `tests/tools/`, cùng runner bun.
- **E2E ở `test-e2e/`** — `test-e2e/<feature>.spec.ts` + `test-e2e/fixtures/`; `playwright.config.ts` trỏ `testDir` về đây.

### 3.1 Test đi cùng code, chạy ở PR

- **Test nằm trong cùng branch và cùng PR với code nó phủ** — commit riêng loại `test:` ([`git-pr.md`](git-pr.md) §1). Pipeline có bước `test-implementer` thì bước đó commit test lên chính branch task.
- **CI** — `.github/workflows/ci.yml` (build + test) và `static-analysis.yml` (chấm code, không chạy code), các job chạy song song:

| Job | Chạy khi | Nội dung |
|---|---|---|
| Static Analysis › `Typecheck · Lint` | mọi PR · push `main`, `dev/**/main`, `refactor/**` | `typecheck` · `lint` |
| Static Analysis › `Fallow` | PR vào `main`, `dev/**/main`; bỏ qua PR phát hành | dead code · trùng lặp · độ phức tạp |
| Static Analysis › `Commitlint` | PR vào `dev/**/main` | title PR + commit |
| CI › `Build` | như `Typecheck · Lint` | `build` |
| CI › `Unit test · backend (bun)` | như `Typecheck · Lint` | `bun run test` + coverage |
| CI › `Unit test · frontend (vitest)` | như `Typecheck · Lint` | `bun run test:fe` + coverage |
| CI › `E2E (playwright)` | PR vào `main` · push `main` | `bun run test:e2e` |

- **PR vào dòng version không chạy E2E** — sửa giao diện thì chạy `bun run test:e2e` ở local trước khi push, nếu không lỗi chỉ lộ ở PR phát hành.
- **Đỏ là chặn merge** — 🚫 không merge PR khi còn job đỏ, kể cả khi repo chưa bật branch protection.
- **Nợ test do review giữ** — PR đổi hành vi mà không kèm test thì phải nêu lý do ở PR body; CI không tự phát hiện "chưa viết test".

---

## 4. Danh mục suite

Tra bảng này để biết **vùng mình sửa đã có suite nào** (chạy đúng suite đó) và **chỗ nào chưa có** (phải bổ sung test).

**Bảng nằm ở [`tests/CATALOG.md`](../../tests/CATALOG.md)** — ở đây chỉ trỏ tới, không chép lại.

**Sinh lại bảng sau khi thêm/đổi thư mục test**, ngay trong cùng thay đổi:

```bash
bun run test:scope --catalog > tests/CATALOG.md
```

Chạy nhiều suite một lượt thì nối path (cùng runner):

```bash
bun test tests/src/server/automations tests/src/features/monitor/business
npx vitest run tests/src/features/automations tests/src/frontend/ui
```

---

## 5. Triết lý không-regression

- **Trước khi đụng code production** — viết characterization/golden test trên hành vi hiện tại (pure fn + API response snapshot qua `app.request`), rồi refactor dưới nền xanh đó.
- **Logic/module mới hoàn toàn** — test-first (TDD thật).
- **Test fail sau khi sửa code** (kể cả lỗi chỉ lộ ở CI) — điều tra **root cause**, sửa code sản phẩm. Không mock/stub để né qua đường code đang lỗi.
- **Mock chỉ hợp lệ cho phụ thuộc ngoài** (API, thư viện nặng/không chạy được dưới jsdom) đã hợp lý từ đầu — không dùng mock để thay cho việc sửa bug vừa phát hiện.

---

## 6. Coverage là số tham khảo

- **Mức phủ không gác merge** — 🚫 không đặt ngưỡng theo phần trăm, kể cả `thresholds` của vitest: cổng theo % đỏ khi thêm code có đủ test, và xanh khi một task merge không kèm test.
- **Đọc số ở đâu** — artifact `coverage-backend` / `coverage-frontend` của lượt CI, hoặc chạy local:

```bash
bun run test:fe                                              # coverage/frontend/
bun run test -- --coverage --coverage-reporter=lcov \
  --coverage-dir=coverage/backend                            # coverage/backend/lcov.info
```

---

## 7. E2E capture

- **Module frontend bắt buộc có bước capture e2e** — Playwright boot app thật (standalone + fixture `.dev-team-agent`) và screenshot mode liên quan; spec này chạy ở PR phát hành.
- **Ảnh capture không ghi vào `docs/`** — chụp vào `testInfo.outputPath(...)` (gitignored) rồi `testInfo.attach(...)` để vào playwright-report, đính vào comment kết quả test trên PR.
- **CI upload artifact** `playwright-report` (E2E) và `coverage-*` (unit).
- **Module backend không bắt buộc e2e** nếu chỉ migrate code — `bun run test:e2e` chạy `--pass-with-no-tests`.
