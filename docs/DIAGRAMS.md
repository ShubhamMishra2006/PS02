# Editable diagram sources

Open in a Mermaid-compatible Markdown viewer. Presentation images are in the diagrams folder. The SQL migrations are the definitive schema.

## Startup and request processing

```mermaid
flowchart TD
  A["Extract ZIP and open project"] --> B["Run npm start"]
  B --> C["Apply SQL migrations"]
  C --> D{"Empty demo database?"}
  D -->|Yes| E["Import fictional data"]
  E --> F["Serve frontend and API"]
  D -->|No| F
  F --> G["Check session and role"]
  G --> H["Read authorized records"]
  G --> I["Validate transactional changes"]
  I --> J["Persist audit and email queue"]
```

## Identity and file access

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as Auth API
  participant D as SQLite
  participant M as Mail adapter
  B->>A: Request code for registered email
  A->>D: Validate role and store expiring digest
  A->>M: Deliver or simulate
  B->>A: Submit challenge and code
  A->>D: Consume once and issue session
  A-->>B: HttpOnly cookie
  B->>A: Open slide or attachment
  A->>D: Check session and current assignment
  alt Authorized
    A-->>B: Private file stream
  else Unassigned
    A-->>B: Unavailable
  end
```

## Booking decisions

```mermaid
flowchart TD
  A["Open IST window"] --> B["Collect team ranks and judge availability"]
  B --> C{"Any missing responses?"}
  C -->|Yes| D["Require manual confirmation"]
  C -->|No| E["Intersect submitted choices"]
  D --> E
  E --> F["Remove overlaps and buffers"]
  F --> G{"Any valid slot?"}
  G -->|No| H["List conflict reason"]
  G -->|Yes| I["Rank and review proposals"]
  I --> J{"Still valid under write lock?"}
  J -->|No| K["Roll back entire batch"]
  J -->|Yes| L["Reserve and queue Calendar sync"]
```

## Meeting and delivery sequence

```mermaid
sequenceDiagram
  participant A as Admin
  participant N as Node server
  participant G as Google Calendar
  participant P as Participants
  A->>N: Confirm reservation
  N->>G: Insert event and request conference
  G-->>N: Pending or ready
  N->>G: Poll conference data
  G-->>N: Meet link
  N->>P: Send details and reminder
  A->>N: Reschedule
  N->>G: Patch same event
  A->>N: Cancel
  N->>G: Delete same event
  N->>P: Notify of cancellation
```

## Scheduling entities

```mermaid
erDiagram
  schedule_windows ||--|{ slots : contains
  schedule_windows ||--o{ form_responses : receives
  form_responses ||--o{ preferences : ranks
  slots ||--o{ preferences : chosen
  slots ||--o{ meetings : reserves
  teams ||--o{ meetings : attends
  meetings ||--|{ meeting_judges : assigns
  judges ||--o{ meeting_judges : attends
  meetings o|--o{ schedule_audit : records
  meetings ||--o{ calendar_holds : protects
  judges ||--o{ assignments : joins
  teams ||--o{ assignments : requires
  teams ||--o{ team_members : includes
```

## Isolated environments

```mermaid
flowchart TD
  A["Launch command"] --> B{"Mode"}
  B -->|start| C["Local demo database"]
  B -->|live| D["Local trial database"]
  B -->|production| E["Private event database"]
  C --> F["Simulated messages"]
  D --> G["Configured test inboxes"]
  E --> H["Imported participant inboxes"]
  G -->|Default| I["Gmail API"]
  G -->|Optional| J["Resend"]
  H --> J
```
