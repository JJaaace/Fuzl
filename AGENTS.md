# Working on Fuzl

Fuzl is an npm-workspace planning app. Use Node **24.18+ within 24.x** and npm **11.x**. Preserve existing flows and unrelated edits. The historical spec and progress notes inform scope and evidence. Email setup and later milestones require their own request.

## Local work

Reuse healthy dev services at `127.0.0.1:5173` and `127.0.0.1:3001`, or start them with `npm run dev`. Use `npm run test:files -- <path>` for an affected offline test and `npm run verify:release` for the full local release gate. See the [verification commands](README.md#development-and-verification). Run safe local checks and fix in-scope failures without pausing for approval. Never use hosted data for a disposable test or reset a real database. Before an authorized hosted migration, review [accounts and migrations](docs/ACCOUNTS.md), Prisma config and the SQL.

## Boundaries

- Live AI, Geoapify, Ticketmaster, real email, hosted writes, commits, pushes and deploys require explicit task authorization. Live evaluation also needs a task-specific request cap. No paid fallback, automatic live retries, billing changes or bulk live evaluation.
- Keep backend settings in ignored `apps/api/.env` and preserve existing values. Use empty credential placeholders and disabled optional features in `.env.example`. Keep secrets, credential URLs, private certificates and raw conversations out of frontend variables, Git, logs, screenshots and reports. Expose the public Supabase URL and publishable key only through the existing API config allowlist.
- Keep raw imports temporary and out of browser storage. Explicit save stores summaries and supporting excerpts. Native messages persist through the membership-checked flow. Preserve identity checks, provider and public-view allowlists, and private-budget protections.
- Preserve strict schema/source validation, explicit AI acceptance and unknown values. Fact status, organizer review, votes, RSVPs and actual attendance are distinct. Keep samples synthetic, labeled and guarded against replacing drafts. Surface real provider errors.

## Read as needed

- [README](README.md) for entry points, development, cleanup and generated assets. [Progress](docs/PROGRESS.md) for relevant milestones and unverified work.
- [Browser setup](docs/BROWSER_SETUP.md) and [UI review](.agents/skills/fuzl-ui-review/SKILL.md) for rendered flows. [Access review](.agents/skills/fuzl-access-review/SKILL.md) for identity and data boundaries. [Extraction evaluation](.agents/skills/fuzl-extraction-eval/SKILL.md) for extraction, transcription and source validation.
