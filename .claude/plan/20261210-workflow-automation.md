# Workflow automation: Audiobook workflow

- Ngày: 2026-12-10
- Nhánh: `develop`
- UI đã có: commit `a49cb74a feat(workflow): add workflows page with run composer, progress matrix and storybook mocks`
- Tham khảo: `C:\Users\datntdev\OneDrive\Obsidian\04. RESOURCES\DailyNotes\20261209.1957 - Storybook from SRT file pipeline.md`

## Mục tiêu

Trang **Workflows** cho Assistant tự chạy chuỗi sản xuất Audiobook cho một tập chương:

1. Viết script audio
2. Gán giọng
3. Sinh audio
4. Lookbook
5. Chia beat
6. Sinh tranh
7. Dựng timeline

Mỗi output đều được **agent verify** kiểm tra trước khi được lưu. Người dùng **chọn thứ tự chạy** và chỉ dừng lại duyệt ở các checkpoint. Mỗi ô (chương, bước) qua được verify thì lưu ngay thành deliverable, nên dừng hay tắt app vẫn chạy tiếp được từ chỗ đã lưu.

## Quy ước thực hiện

- Mỗi **Task** là **một commit**, làm **tuần tự** theo thứ tự trong file này.
- Mỗi **Subtask** giao cho một **subagent Sonnet** chạy **song song**. Các subtask trong cùng task sửa các file khác nhau. Phần dùng chung (đăng ký module trong `commands.rs`, `features.rs`, `container.rs`, và i18n) do agent chính ghép sau khi các subagent xong.
- Commit message: `<type>(<scope>): <summary>`, summary không quá 100 ký tự, kết thúc bằng dòng `Co-Authored-By`.
- Tuân thủ `.claude/rules/conventions.md`, `.claude/rules/coding_angular.md` và `AGENTS.md`:
  - Không viết comment cho member.
  - Không có nested function.
  - Không lặp code.
  - Import nằm trên một dòng, tối đa 100 ký tự.
  - Không viết test nếu không được yêu cầu.
  - Chỉ sửa trong `angular/`, `desktop/`, `backend/`, `playwright/`.
- Trước mỗi commit phải sạch: `pnpm lint` và `pnpm format`. Ngoài ra, nếu task có Angular thì chạy `ng build`; nếu có Rust thì chạy `cargo check`.
- Hợp đồng dữ liệu là `angular/services/models/workflow.models.ts`. Struct Rust phải serialize khớp với file này (camelCase). Thay đổi hợp đồng thì sửa cả hai phía trong cùng task.

---

## Phần A: Vòng đời một ô và agent verify

### A1. Trạng thái của ô

```
pending ──► queued ──► running ──► verifying ──► done
                ▲                      │
                │      (không đạt, attempts < maxAttempts)
                └──────── retry ◄──────┤
                                       │ (không đạt, hết lượt thử)
                                       ▼
                                    review ──approve──► done
                                       │
                                       └──regenerate──► queued (attempts = 0, kèm góp ý)
running ──lỗi hệ thống──► failed ──retry run──► queued
```

- `verifying` là trạng thái mới, cần thêm vào `WorkflowCellState` ở cả Angular và Rust.
- `review` xảy ra trong 2 trường hợp:
  - Verify không đạt sau khi đã hết số lần thử.
  - Bước đó là **checkpoint** và verify đã đạt: người dùng duyệt output đã được kiểm tra sạch.
- `failed` chỉ dành cho lỗi hệ thống: engine offline, hết quota, crash. Lỗi về chất lượng output không bao giờ dẫn tới `failed` mà luôn đi đường verify, retry rồi review.

### A2. Ba lớp verify

Mỗi bước khai báo một **VerifyPlan** gồm các lớp sau, chạy theo thứ tự. Lớp trước không đạt thì dừng, không chạy lớp sau, để tiết kiệm chi phí.

| Lớp | Bản chất | Chi phí | Khi nào chạy |
|---|---|---|---|
| `code` | Validator bằng code, kết quả cố định | ~0 | Luôn chạy |
| `llm` | Agent reviewer, **khác phiên** với agent đã tạo output | Token | Các bước có nội dung văn bản: script, lookbook, beats |
| `vision` | Model vision so ảnh với lookbook | Ảnh | Các bước có TTI: lookbook, images |

VerifyPlan của từng bước:

| Bước | `code` | `llm` | `vision` |
|---|---|---|---|
| script | `scripting/review.rs`: block hợp lệ, speaker tồn tại, câu không quá N từ | Có sót hoặc thêm đoạn so với nguyên tác không, speaker có nhất quán, lời thoại có đúng người nói | — |
| voices | Mọi speaker đã có voice, engine của voice khả dụng | — | — |
| audio | Đủ segment, không có file 0 byte, thời lượng khớp ước tính ±50%, không có đoạn im lặng quá dài | — | — |
| lookbook | Mỗi nhân vật hoặc bối cảnh mới đều có ref, ID không trùng | Mô tả có khớp với knowledge base không | Ref có đúng mô tả, nhất quán giữa các góc |
| beats | Phủ hết block, không chồng, độ dài nằm trong `beatSeconds ×[0,5; 1,5]`, ID có trong lookbook | Action và shot có khớp lời thoại của beat không | — |
| images | Đủ ảnh cho mọi beat, đúng tỉ lệ 16:9 | — | Đúng nhân vật và trang phục so với ref, không có chữ lạ, không lỗi tay |
| timeline | Tổng thời lượng bằng thời lượng audio, không hở, không chồng | — | — |

### A3. Kết quả verify và cách xử lý

- Mỗi lớp trả về `CheckResult { layer, pass, score?, issues: [{ code, message, target? }] }`. Trường `target` chỉ ra vị trí lỗi, ví dụ `block:B12` hoặc `beat:7`.
- **Không đạt và còn lượt** (`attempts < maxAttempts`, mặc định 2): đưa ô về `queued`. Lần chạy sau, `issues` được gửi kèm làm **góp ý** cho agent tạo output, nên agent chỉ phải sửa phần lỗi.
- **Sửa một phần:** các bước làm theo từng phần tử (images theo beat, audio theo segment) chỉ chạy lại những phần tử có lỗi trong `target`, không làm lại cả chương.
- **Hết lượt:** tạo `review`. Summary liệt kê các issue còn lại; UI hiện danh sách lỗi có link tới phần tử bị lỗi.
- **Ngưỡng tự duyệt:** reviewer LLM hoặc vision trả về `score` từ 0 đến 1. Kết quả đạt khi `score ≥ autoPassScore`, mặc định 0,8, có thể cấu hình trong Settings. Nằm trong khoảng 0,6–0,8 thì đạt nhưng gắn cờ `warn` và ghi log.
- Agent reviewer dùng prompt và phiên riêng, không thấy lịch sử của agent đã tạo output. Có thể cấu hình **model khác** trong Settings → Agents, mục "Verifier".

### A4. Lưu trữ và hiển thị

- Bảng `workflow_checks(run_id, chapter_id, step, attempt, layer, pass, score, issues_json, created_at)`.
- Console log có thêm level `CHECK`. Ví dụ: `16:02:11 CHECK [beats ch03] code ✓ · llm ✗ 0.62: beat 7 action không khớp thoại`.
- Ma trận hiện ô `verifying` bằng icon riêng. Tooltip của ô ghi số lần thử: `lần 2/3`.
- Thẻ review hiện danh sách `issues` theo từng lớp.

---

## Phần B: Điều khiển thứ tự chạy

### B1. Các chế độ người dùng chọn khi tạo run

Thêm trường `order` vào `WorkflowStartRequest` và `WorkflowRun`.

| `order` | Ý nghĩa | Phù hợp khi |
|---|---|---|
| `pipelined` (mặc định) | Cuốn chiếu: mỗi bước là một làn, chương xong bước nào thì vào làn kế tiếp, các làn chạy song song | Muốn nhanh và có deliverable sớm |
| `chapter` | Theo chiều sâu: chương N xong **tất cả** các bước rồi mới bắt đầu chương N+1 | Muốn duyệt kỹ chương đầu; ít tài nguyên; muốn bản xem trước hoàn chỉnh sớm nhất |
| `step` | Theo chiều rộng: bước S chạy **hết** các chương rồi mới sang bước S+1 | Muốn duyệt gom (ví dụ duyệt toàn bộ script một lần); muốn chốt cast hoặc lookbook cho cả tập trước khi sinh tranh |

### B2. Ràng buộc luôn đúng, bất kể chế độ

1. **Trong một chương, các bước chạy đúng thứ tự.** Ô (c, s) chỉ chạy được khi ô (c, s−1) đã `done`.
2. **Làn chạy lần lượt:** `voices` và `lookbook` chạy song song = 1 và theo thứ tự `seq` tăng dần, để chương sau thấy được speaker, nhân vật và bối cảnh của chương trước.
3. **Checkpoint chỉ chặn chương của nó.** Ngoại lệ: ở chế độ `step`, checkpoint chặn cả **bước tiếp theo của mọi chương**, vì người dùng đã chọn duyệt theo bước.
4. **Ưu tiên:** khi nhiều ô cùng sẵn sàng trong một làn, chọn `seq` nhỏ nhất trước. Ô đang chạy lại sau verify được ưu tiên hơn ô mới.
5. **Giới hạn tài nguyên** theo engine, cấu hình trong Settings → Pipelines: `llm` 2, `tts` 1 (local) hoặc N (cloud), `tti` theo engine, `code` không giới hạn, `vision` 2. Một ô chiếm chỗ trong **làn của bước** đồng thời trong **pool của engine** mà nó dùng.

### B3. Thuật toán lập lịch

Đây là vòng `tick`, chạy mỗi khi có sự kiện: ô xong, review được giải quyết, run đổi trạng thái, giới hạn thay đổi.

```
tick(run):
  if run.status in (paused, cancelled, completed): return
  ready = [cell for cell in run.cells if cell.state == queued and is_ready(run, cell)]
  sort ready by priority(run.order, cell)
  for cell in ready:
    if lane_has_slot(cell.step) and engine_pools_have_slot(cell.step):
      start(cell)   # running → verifying → …

is_ready(run, cell):
  prev_done = cell.step is first or cell(chapter, prev step).state == done
  if not prev_done: return false
  match run.order:
    pipelined: return true
    chapter:   return every cell of chapters with smaller seq is done/skipped
    step:      return every cell of the previous step (all chapters) is done/skipped

priority(order, cell):
  retry first, then:
    pipelined: (step index descending, seq ascending)   # đẩy chương đi trước về đích sớm
    chapter:   (seq ascending, step index ascending)
    step:      (step index ascending, seq ascending)
```

- Khi bắt đầu run, mọi ô ở trạng thái `queued`. Hàm `is_ready` quyết định ô nào thật sự được chạy, nên UI hiện `queued` cho các ô đang chờ tới lượt.
- **Đổi thứ tự khi đang chạy:** lệnh `workflow_run_control` có thêm action `reorder` kèm `order` mới. Lệnh này chỉ ảnh hưởng tới các ô chưa chạy.
- **Ưu tiên một chương:** action `prioritize` kèm `chapterId` đẩy chương đó lên đầu trong mọi làn. Ví dụ: muốn xem chương 5 trước.
- **Bỏ qua:** action `skip` kèm `chapterId` và `step` đánh dấu ô `skipped`, để người dùng tự làm ô đó trong module.

### B4. UI điều khiển thứ tự

- **Form tạo run**, thêm mục *Thứ tự chạy*: 3 lựa chọn `pipelined`, `chapter`, `step`, mỗi cái có sơ đồ minh họa nhỏ (lưới 3×3 tô theo thứ tự chạy) và mô tả ngắn.
- **Trang run:**
  - Badge hiện thứ tự đang dùng, có menu đổi thứ tự (`reorder`).
  - Menu chuột phải trên tiêu đề hàng của ma trận: "Ưu tiên chương này" (`prioritize`).
  - Menu trên từng ô: "Bỏ qua" (`skip`) hoặc "Chạy lại" (đưa ô về `queued`).
  - Ô `queued` có tooltip lý do đang chờ: "chờ ô trước", "chờ checkpoint", "làn đầy", "chờ chương trước" (chế độ `chapter`), "chờ hết bước trước" (chế độ `step`). Lý do lấy từ trường `waitReason` mà backend trả về.

---

## Phần C: Các quyết định khác

- **Thời gian do code quyết định.** AI chỉ quyết định **nội dung**. Thời gian lấy từ thời lượng thật của từng `AudioRecord` cộng với các khoảng pause trong `MixSettings`; không cần SRT. Beat tham chiếu theo **khoảng block ID**.
- **Thực thi qua pipeline.** Mỗi ô khi chạy tạo pipeline task gắn `workflow_run_id`, và ô lưu lại `pipeline_id`. Dùng lại các job sẵn có:

  | Bước | Job |
  |---|---|
  | audio | `audio` |
  | lookbook, images | `image` hoặc storyboard render |
  | timeline | `encoder` |

  Các bước LLM và verify chạy qua agent trong Settings (cách gọi như `features/pipeline/agent.rs`, dùng skill MCP `project-scripting`) và được bọc thành pipeline task để có log, hủy và thử lại.
- **Engine của từng bước:**

  | Bước | Engine | Module | Checkpoint mặc định |
  |---|---|---|---|
  | script | LLM | scripting | có |
  | voices | CODE | audiobook | không |
  | audio | TTS | audiobook | không |
  | lookbook | LLM + TTI | lookbook | có |
  | beats | LLM + CODE | storyboard | không |
  | images | CODE + TTI | storyboard | có |
  | timeline | CODE | video (encoder) | không |

## Hiện trạng

- **Angular** đã xong: `features/workflow/` (board: runs, gallery, compose, run, matrix), `services/workflow-*`, story `Screens/Workflows` với mock IPC.
- **4 lệnh IPC đang dùng:** `workflow_run_list`, `workflow_run_start`, `workflow_run_control`, `workflow_review_resolve`.
- **Backend** chưa có gì cho workflow.
- Hợp đồng cần mở rộng:
  - `WorkflowRun`: thêm `order`, `maxAttempts`.
  - `WorkflowCell`: thêm `attempts`, `waitReason`, `pipelineId`, `lastCheck`.
  - `WorkflowCellState`: thêm `verifying`.
  - `WorkflowControl`: thêm `reorder`, `prioritize`, `skip`, `rerun`.
  - `WorkflowLogLevel`: thêm `check`.
  - Model mới: `WorkflowCheck`.

---

## Task 1: Hợp đồng dữ liệu, lưu trữ và IPC

Commit: `feat(workflow): persist workflow runs, checks and ordering with run commands`

### 1a. Migration và repository
- File:
  - `desktop/src/infra/storage/migrations/ws/0.2.0_3__ws_workflow.sql`
  - `desktop/src/features/workflow/repository.rs`
- Bảng:
  - `workflow_runs(id, project_id, template, mode, order, status, beat_seconds, max_attempts, steps_json, gates_json, created_at, updated_at)`
  - `workflow_run_chapters(run_id, chapter_id, seq, title, priority)`
  - `workflow_cells(run_id, chapter_id, step, state, progress, note, attempts, wait_reason, pipeline_id, feedback_json)`
  - `workflow_checks(...)`, theo A4
  - `workflow_deliverables(id, run_id, chapter_id, step, summary, ref_json, saved_at)`
  - `workflow_reviews(id, run_id, chapter_id, step, summary, issues_json, created_at)`
  - `workflow_log(run_id, time, level, step, chapter_id, text)`
- Mỗi lần ghi một ô, check, deliverable hoặc review là một transaction riêng.

### 1b. Models và commands (Rust)
- File:
  - `desktop/src/features/workflow/models.rs`
  - `desktop/src/features/workflow/service.rs` (khung)
  - `desktop/src/commands/workflow.rs`
- Enum và struct theo hợp đồng đã mở rộng.
- 4 lệnh IPC. `start` tạo run và các ô `queued`. Lệnh `control` nhận mọi action trong `WorkflowControl`; ở task này chỉ cập nhật trạng thái.

### 1c. Hợp đồng và luồng event bên Angular
- File:
  - `angular/services/models/workflow.models.ts`
  - `angular/services/workflow-store.service.ts`
  - `angular/services/workflow-context.service.ts`
- Mở rộng type như trên. Thêm `WorkflowEvent` (`runUpdated`, `cellUpdated`, `check`, `log`) và lệnh `workflow_run_subscribe` dùng `ipc.channel`.
- Cập nhật fixtures và mocks trong `angular/stories/screens/workflow.*` theo hợp đồng mới.

## Task 2: Bộ điều phối với vòng đời có verify và thứ tự chạy

Commit: `feat(workflow): schedule cells by run order with verify-retry lifecycle`

### 2a. Rules thuần
- File: `desktop/src/features/workflow/rules.rs`
- Chuyển trạng thái theo A1.
- `is_ready`, `priority`, `wait_reason` theo B2 và B3.
- Tính trạng thái run từ các ô; xử lý `reorder`, `prioritize`, `skip`, `rerun`.

### 2b. Bộ lập lịch
- File: `desktop/src/features/workflow/scheduler.rs`
- Vòng `tick`, làn theo bước, pool theo engine, giới hạn đọc từ Settings → Pipelines.
- Pause, cancel (qua `PipelineExecutor::cancel_pipeline`), retry.
- Trait `StepRunner { run(ctx, cell, feedback) -> StepOutput }` và `Verifier { verify(ctx, cell, output) -> CheckResult }` để Task 3, 5 và 6 cắm vào.

### 2c. Service, khôi phục và event
- File: `desktop/src/features/workflow/service.rs`, cùng một hook trong `bootstrap.rs`.
- Khi mở workspace: ô `running` hoặc `verifying` được đưa về `queued`, rồi `tick` các run đang chạy.
- Phát `WorkflowEvent` và ghi log console, có level `check`.

## Task 3: Khung verify

Commit: `feat(workflow): add layered verifier with code, reviewer agent and vision checks`

### 3a. Khung và lớp code
- File: `desktop/src/features/workflow/verify/plan.rs` và `verify/code.rs`
- `VerifyPlan` của từng bước theo bảng A2: thứ tự các lớp, dừng ngay khi một lớp không đạt.
- Trait `CodeValidator` và registry cho từng bước. Ghi kết quả vào `workflow_checks`.
- Gom issue thành `feedback_json` để gửi cho lần chạy lại; chạy lại một phần theo `target`.

### 3b. Agent reviewer LLM
- File: `desktop/src/features/workflow/verify/reviewer.rs` và `features/workflow/prompts/review-*.md`
- Mở phiên agent riêng, có thể dùng model "Verifier" trong Settings → Agents.
- Prompt cho từng bước: script, lookbook, beats. Kết quả là JSON `{ pass, score, issues[] }`, parse chặt; JSON không hợp lệ thì coi như không đạt và hỏi lại một lần.

### 3c. QA bằng vision
- File: `desktop/src/features/workflow/verify/vision.rs`
- Gửi ảnh cùng các ref trong lookbook cho model vision và chấm từng tiêu chí ở A2. Trả về issue có `target: beat:N` hoặc `ref:ID`.

### 3d. Cài đặt cho verify (Angular)
- File: `angular/features/settings/agents/*` và `angular/features/settings/general/*` (tab Pipelines)
- Chọn model Verifier; cấu hình `autoPassScore`, `maxAttempts` mặc định và giới hạn của từng engine.

## Task 4: UI cho verify và thứ tự chạy

Commit: `feat(workflow): show verify checks and let users control run order`

### 4a. Form tạo run: thứ tự chạy
- File: `angular/features/workflow/board/compose.component.*`, cùng một component mới `_components/order-diagram.component.*`
- Thêm mục *Thứ tự chạy* với 3 lựa chọn kèm sơ đồ theo B4, và ô *Số lần thử khi verify không đạt*.

### 4b. Trang run và ma trận
- File:
  - `angular/features/workflow/board/run.component.*`
  - `angular/features/workflow/board/matrix.component.*`
- Badge và menu đổi thứ tự; menu "Ưu tiên chương này" trên tiêu đề hàng; menu "Bỏ qua" và "Chạy lại" trên ô.
- Ô `verifying`; tooltip có số lần thử và `waitReason`.

### 4c. Thẻ review và console
- File: `angular/features/workflow/board/run.component.*` (phần review và console), cùng một component mới `board/checks.component.*`
- Danh sách issue theo từng lớp; dòng log `CHECK` có màu riêng.

### 4d. Story và i18n
- File: `angular/stories/screens/workflow.*`, locale vi/en
- Thêm story: ô `verifying`, review sau khi verify không đạt, và 3 thứ tự chạy.

## Task 5: Thực thi stage Audio kèm validator

Commit: `feat(workflow): run script, voice and audio steps with their validators`

### 5a. Script
- File: `desktop/src/features/workflow/steps/script.rs` và `verify/validators/script.rs`
- Gọi agent với skill `project-scripting`, nhận góp ý từ lần verify trước, apply qua `scripting/apply.rs`.
- Validator code bọc `scripting/review.rs`.

### 5b. Gán giọng
- File: `desktop/src/features/workflow/steps/voices.rs` và `verify/validators/voices.rs`
- Tự gán voice cho speaker mới theo thông tin cast; không tìm được thì tạo `review`.

### 5c. Sinh audio
- File: `desktop/src/features/workflow/steps/audio.rs` và `verify/validators/audio.rs`
- Tạo pipeline job `audio`. Khi chạy lại một phần, chỉ sinh lại các segment có lỗi trong `target`.

## Task 6: Thực thi stage Storybook kèm validator

Commit: `feat(workflow): build lookbook, beats, illustrations and timeline with validators`

### 6a. Lookbook
- File: `steps/lookbook.rs` và `verify/validators/lookbook.rs`
- LLM trích nhân vật và bối cảnh mới; chỉ render ref cho mục mới.

### 6b. Chia beat
- File: `steps/beats.rs` và `verify/validators/beats.rs`
- LLM trả JSON beat theo khoảng block. Validator kiểm tra phủ đủ, độ dài và ID. Lưu thành scene/frame của storyboard.

### 6c. Sinh tranh
- File: `steps/images.rs` và `verify/validators/images.rs`
- Dựng prompt theo template, cache theo hash; khi chạy lại một phần, chỉ sinh lại các beat có lỗi.

### 6d. Timeline
- File: `steps/timeline.rs` và `verify/validators/timeline.rs`
- Tính thời gian từ audio thật, Ken Burns và crossfade theo `shot_type`, ghi vào encoder project.

## Task 7: Panel Assistant 2 mode

Commit: `feat(assistant): split assistant panel into workflow and chat modes`

### 7a. Chuyển mode
- File: `angular/features/assistant/chat/header.component.*`, `assistant.service.ts`
- Thêm segments `Workflow | Chatbot`; mode Chatbot giữ nguyên hành vi hiện tại.

### 7b. Mode Workflow
- File: thư mục mới `angular/features/assistant/workflow/`
- Hiện run đang chọn: hàng đợi review kèm issue của verify, console, và khung chat để trao đổi với Assistant tại một checkpoint. Lời nhắn trong khung chat trở thành góp ý cho lần regenerate.

### 7c. Story và i18n
- File: `angular/stories/features/assistant*.ts`, locale vi/en

## Task 8: Liên kết pipeline và ước tính bằng dữ liệu thật

Commit: `feat(workflow): link cells to pipeline logs and estimate from real data`

### 8a. Liên kết pipeline
- File: `angular/features/workflow/board/matrix.component.*`, `angular/features/pipeline/*`
- Ô có `pipelineId` mở được pipeline log; trang Pipeline history lọc được theo workflow.

### 8b. Ước tính bằng dữ liệu thật
- File: `angular/features/workflow/workflow.rules.ts`, cùng lệnh mới `workflow_estimate`
- Dùng ký tự script, thời lượng audio thật và tốc độ đọc theo ngôn ngữ; cộng thêm chi phí verify: token của reviewer và số ảnh vision.

---

## Rủi ro và việc cần chốt

- **Chi phí TTI:** với beat 8s, 16 chương khoảng 5 giờ 16 phút audio cần khoảng 2.400 tranh, chưa tính verify bằng vision. Cân nhắc beat mặc định 12–20s kết hợp Ken Burns.
- **Chi phí verify:** reviewer LLM làm tăng khoảng 30–50% số token của các bước văn bản; vision tốn thêm một lần gọi cho mỗi ảnh. Cho phép tắt từng lớp cho mỗi bước trong Settings.
- **Chọn model sinh ảnh:** cần model hỗ trợ nhiều ảnh tham chiếu; engine hiện có là `codex_image` và `flow`.
- **Nhất quán nhân vật:** cần character sheet nhiều góc trong lookbook trước khi bật bước images.
- **Chế độ `step` và checkpoint:** duyệt gom nhiều chương một lúc cần UI duyệt hàng loạt (approve nhiều review cùng lúc). Hiện để ở Task 4b, nếu quá lớn thì tách thành task riêng.
