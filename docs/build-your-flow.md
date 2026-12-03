# Build Your Power Automate Flow: Step-by-Step Guide

This guide walks you through building the full production flow from scratch, based on the reference implementation (`Cron Version - PowerAutomate -> Email -> CPL`). Every action group is documented in order.

---

## Prerequisites

- Power Automate (make.powerautomate.com) — Premium or per-flow plan (HTTP connector requires premium)
- Slack user token (`xoxp-`) with `lists:read` and `files:read` scopes
- Office 365 account for email
- SharePoint site for token storage and report archiving
- (Optional) Microsoft Dataverse / AI Builder for the AI summary
- (Optional) Dynatrace API token with `bizevents.ingest` scope

---

## Overview: Flow sections

| Section | Purpose |
|---|---|
| 1. Trigger | Weekly recurrence |
| 2. Token rotation | Refresh Slack OAuth token |
| 3. Fetch the list | HTTP call to Slack |
| 4. Parse + map fields | Extract field values by ID |
| 5. Filter | Remove closed/blank items |
| 6. Diff (optional) | Find new and changed items vs last week |
| 7. AI summary (optional) | AI Builder paragraph |
| 8. Build HTML | Assemble the email table |
| 9. Send email | Office 365 Outlook |
| 10. Save to SharePoint | Archive the report |
| 11. Update snapshot | Persist current state for next diff |
| 12. Dynatrace bizevent | Track run in observability platform |

---

## Section 1: Trigger

**Action type:** Recurrence

| Setting | Value |
|---|---|
| Frequency | Week |
| Interval | 1 |
| Time zone | Eastern Standard Time |
| On these days | Monday |
| At these hours | 10 |
| At these minutes | 0 |

> Change the day/time to suit your team. The reference flow runs Monday 10am ET.

---

## Section 2: Token rotation

Slack user tokens can expire. The flow stores a refresh token in SharePoint and rotates it on every run.

### 2a. Get current refresh token from SharePoint

**Action:** SharePoint — Get item  
- **Site Address:** your SharePoint personal site (e.g., `https://yourcompany-my.sharepoint.com/personal/your_name_yourcompany_com`)  
- **List Name:** your token storage list (create a SharePoint list with one column: `RefreshToken`)  
- **Id:** 1 (the single row)

### 2b. Call Slack oauth.v2.access to get a new access token

**Action:** HTTP  
- **Method:** POST  
- **URI:** `https://slack.com/api/oauth.v2.access`  
- **Headers:**
  - `Content-Type`: `application/x-www-form-urlencoded`
- **Body:**
  ```
  client_id=YOUR_CLIENT_ID&client_secret=YOUR_CLIENT_SECRET&grant_type=refresh_token&refresh_token=@{body('Get_Refresh_Token')?['RefreshToken']}
  ```

> ⚠️ **Never hardcode `client_secret` in the flow definition.** Store it in Azure Key Vault or as an environment variable and reference it via a Key Vault action. The reference flow had the secret embedded in plaintext — that is a security risk; rotate the secret before using the flow in production.

### 2c. Parse the token response

**Action:** Parse JSON  
- **Content:** `@body('HTTP_Refresh_Token')`  
- **Schema:**
  ```json
  {
    "type": "object",
    "properties": {
      "ok": { "type": "boolean" },
      "authed_user": {
        "type": "object",
        "properties": {
          "access_token": { "type": "string" },
          "refresh_token": { "type": "string" }
        }
      }
    }
  }
  ```

### 2d. Save the new refresh token back to SharePoint

**Action:** SharePoint — Update item  
- **Site Address:** same as 2a  
- **List Name:** same token storage list  
- **Id:** 1  
- **RefreshToken:** `@{body('Parse_Token_Response')?['authed_user']?['refresh_token']}`

### 2e. (Optional) Email yourself a backup copy of the token

**Action:** Office 365 Outlook — Send an email  
Useful during initial setup. Remove once stable.

### 2f. Set a variable for the access token

**Action:** Initialize variable  
- **Name:** `SlackAccessToken`  
- **Type:** String  
- **Value:** `@{body('Parse_Token_Response')?['authed_user']?['access_token']}`

---

## Section 3: Fetch the Slack List

**Action:** HTTP  
- **Method:** POST  
- **URI:** `https://slack.com/api/slackLists.items.list`  
- **Headers:**
  - `Authorization`: `Bearer @{variables('SlackAccessToken')}`  
  - `Content-Type`: `application/json; charset=utf-8`  
- **Body:**
  ```json
  {
    "list_id": "F0A7RJAN65A"
  }
  ```

> Replace `F0A7RJAN65A` with your list ID. You can find it in the URL when you open the list in Slack, or via `slackLists.list`.

**Parse JSON** the response with schema:
```json
{
  "type": "object",
  "properties": {
    "ok": { "type": "boolean" },
    "items": { "type": "array" }
  }
}
```

---

## Section 4: Select (map fields)

**Action:** Select  
- **From:** `@body('Parse_List_Response')?['items']`  
- **Map:** Each output field uses an XPath expression to pull the value from the opaque `fields` array.

### The XPath pattern

Slack returns fields as an array of `{key, value, text}` objects. The key is a workspace-unique ID like `Col0A7FKQ1BCK`. To extract a value by key:

**For text fields:**
```
@{xpath(xml(json(concat('{"r":{"f":', string(item()?['fields']), '}}'))), 'string(/r/f[key="YOUR_FIELD_ID"]/text)')}
```

**For select/status fields (option ID):**
```
@{xpath(xml(json(concat('{"r":{"f":', string(item()?['fields']), '}}'))), 'string(/r/f[key="YOUR_FIELD_ID"]/value)')}
```

### Reference: ACE Services field IDs

Use these in the Select map if you're building the ACE Services flow from scratch:

| Semantic role | Field ID | Type |
|---|---|---|
| action_item | *(your title field ID)* | text |
| status_raw | *(your status field ID)* | select → option ID |
| next_steps | *(your next steps field ID)* | text |
| owner | *(your owner field ID)* | text |
| priority | *(your priority field ID)* | text |
| requestor | *(your requestor field ID)* | text |
| due | *(your due date field ID)* | text |
| notes | *(your notes field ID)* | text |

> Use the configurator at `index.html` to auto-detect your actual field IDs from a live API call.

### Status option ID mapping

Slack's status options use opaque IDs. Add a human-readable `status` field to the Select map using nested `if()` expressions:

```
@{if(equals(xpath(xml(json(concat('{"r":{"f":', string(item()?['fields']), '}}'))), 'string(/r/f[key="STATUS_FIELD_ID"]/value)'), 'OptE0MOASMI', 'In Progress',
  if(equals(...), 'On-Hold',
    if(equals(...), 'Open',
      'Closed')))}
```

**ACE Services option IDs:**
| Option ID | Label |
|---|---|
| `OptE0MOASMI` | In Progress |
| `OptM3R0NEPA` | On-Hold |
| `OptA2Y681E6` | Open |
| `Opt260HLUJM` | Closed |

---

## Section 5: Filter

### 5a. Remove blank items

**Action:** Filter array  
- **From:** `@body('Select_Fields')`  
- **Where:** `@not(equals(item()?['action_item'], ''))`

### 5b. Remove closed items

**Action:** Filter array  
- **From:** output of 5a  
- **Where:** `@not(equals(item()?['status_raw'], 'Opt260HLUJM'))`  
  *(replace with your Closed option ID)*

### 5c–5e. Split by status (optional, for the HTML summary counts)

Add three more Filter array actions to get separate arrays for In Progress, On-Hold, and Open:

- In Progress: `@equals(item()?['status_raw'], 'OptE0MOASMI')`
- On-Hold: `@equals(item()?['status_raw'], 'OptM3R0NEPA')`
- Open: `@equals(item()?['status_raw'], 'OptA2Y681E6')`

Use `length()` on each to get counts for the email summary section.

---

## Section 6: Diff against last week (optional)

This section finds new items and status changes since the last run.

### 6a. Load snapshot from SharePoint

**Action:** SharePoint — Get file content using path  
- **Site Address:** `https://yourcompany.sharepoint.com/sites/YourSite`  
- **File path:** `/Documents/CPL Snapshots/cpl-snapshot.json`

**Parse JSON** the file content (array of `{id, status_raw}` objects).

### 6b. Find new items

**Action:** Filter array  
- **From:** active items (output of 5b)  
- **Where:** `@not(contains(string(body('Parse_Snapshot')), item()?['id']))`

### 6c. Find changed items

**Action:** Filter array  
- **From:** active items  
- **Where:** Use a Compose + contains() pattern to compare current status_raw against the snapshot entry for the same ID.

---

## Section 7: AI Summary (optional)

Requires Microsoft Dataverse (AI Builder).

### 7a. Create the AI Builder prompt

1. Go to [make.powerapps.com](https://make.powerapps.com) → AI Builder → Prompts → New prompt
2. Write a prompt like:
   ```
   You are summarizing a weekly project status report for the HCA account team.
   
   Active items: [ACTIVE_COUNT]
   In Progress: [IP_COUNT]
   On-Hold: [OH_COUNT]
   Open: [OPEN_COUNT]
   New this week: [NEW_COUNT]
   
   Write a 2-3 sentence executive summary suitable for a Monday morning email.
   Keep it factual and professional.
   ```
3. Save the prompt and copy its record ID (a GUID like `a62c3340-db2d-4c91-9c68-0efe7f8c420f`)

### 7b. Add the Run Prompt action

**Action:** Microsoft Dataverse — Perform an unbound action  
- **Action Name:** `msdyn_RunPrompt`  
- **PromptId:** your prompt GUID  
- **InputParameters:** JSON object with the count fields populated from `length()` expressions on the filtered arrays

The output is in `outputs()?['body']?['OutputText']`.

---

## Section 8: Build the HTML email body

### 8a. Initialize variable

**Action:** Initialize variable  
- **Name:** `ActiveRowsHTML`  
- **Type:** String  
- **Value:** *(empty)*

### 8b. For each active item, append an HTML row

**Action:** Apply to each  
- **Input:** output of Filter Active (Section 5b)  
- **Inside:** Append to string variable `ActiveRowsHTML`

Row template:
```html
<tr>
  <td style="padding:8px 12px;border-bottom:1px solid #eee;font-size:13px">@{items('Apply_to_each')?['action_item']}</td>
  <td style="padding:8px 12px;border-bottom:1px solid #eee;font-size:13px">@{items('Apply_to_each')?['status']}</td>
  <td style="padding:8px 12px;border-bottom:1px solid #eee;font-size:13px">@{items('Apply_to_each')?['owner']}</td>
  <td style="padding:8px 12px;border-bottom:1px solid #eee;font-size:12px;color:#555">@{items('Apply_to_each')?['next_steps']}</td>
</tr>
```

### 8c. Build the new items section (optional)

Same pattern but iterate over new items (Section 6b output) into a `NewItemsHTML` variable.

---

## Section 9: Send the email

**Action:** Office 365 Outlook — Send an email (V2)  
- **To:** your recipients  
- **Subject:** `CPL Weekly Report — @{formatDateTime(utcNow(), 'MMMM dd, yyyy')}`  
- **Is HTML:** Yes  
- **Body:**

```html
<div style="font-family:sans-serif;max-width:800px;margin:0 auto">
  <h2 style="color:#1a1a2e;border-bottom:3px solid #6366f1;padding-bottom:10px">
    CPL Weekly Report
  </h2>
  <p style="color:#64748b;font-size:13px">
    @{formatDateTime(utcNow(),'dddd, MMMM d yyyy')} &middot; Week @{formatDateTime(utcNow(),'WW')}
  </p>

  <!-- AI summary (if using AI Builder) -->
  <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:14px 16px;margin:16px 0;font-size:14px;color:#166534">
    @{outputs('Run_Prompt')?['body']?['OutputText']}
  </div>

  <!-- Status summary counts -->
  <div style="display:flex;gap:12px;margin:16px 0">
    <div style="background:#eff6ff;border-radius:8px;padding:12px 18px;text-align:center">
      <div style="font-size:24px;font-weight:700;color:#1d4ed8">@{length(body('Filter_Active'))}</div>
      <div style="font-size:11px;color:#1d4ed8">Active</div>
    </div>
    <div style="background:#f0fdf4;border-radius:8px;padding:12px 18px;text-align:center">
      <div style="font-size:24px;font-weight:700;color:#166534">@{length(body('Filter_InProgress'))}</div>
      <div style="font-size:11px;color:#166534">In Progress</div>
    </div>
    <div style="background:#fef9c3;border-radius:8px;padding:12px 18px;text-align:center">
      <div style="font-size:24px;font-weight:700;color:#854d0e">@{length(body('Filter_OnHold'))}</div>
      <div style="font-size:11px;color:#854d0e">On-Hold</div>
    </div>
    <div style="background:#fef2f2;border-radius:8px;padding:12px 18px;text-align:center">
      <div style="font-size:24px;font-weight:700;color:#991b1b">@{length(body('Filter_New'))}</div>
      <div style="font-size:11px;color:#991b1b">New</div>
    </div>
  </div>

  <!-- Active items table -->
  <h3 style="font-size:14px;color:#1a1a2e;margin:20px 0 8px">Active Items</h3>
  <table style="width:100%;border-collapse:collapse;font-size:13px">
    <thead>
      <tr style="background:#f8fafc">
        <th style="padding:8px 12px;text-align:left;border-bottom:2px solid #e2e8f0">Item</th>
        <th style="padding:8px 12px;text-align:left;border-bottom:2px solid #e2e8f0">Status</th>
        <th style="padding:8px 12px;text-align:left;border-bottom:2px solid #e2e8f0">Owner</th>
        <th style="padding:8px 12px;text-align:left;border-bottom:2px solid #e2e8f0">Next Steps</th>
      </tr>
    </thead>
    <tbody>@{variables('ActiveRowsHTML')}</tbody>
  </table>
</div>
```

---

## Section 10: Save to SharePoint

**Action:** SharePoint — Create file  
- **Site Address:** `https://yourcompany.sharepoint.com/sites/YourSite`  
- **Folder path:** `/Path/To/Weekly Reports/@{formatDateTime(utcNow(),'yyyy')}`  
- **File name:** `Report-@{formatDateTime(utcNow(),'yyyy-MM-dd')}.html`  
- **File content:** the full HTML email body from Section 9

> To create the year folder automatically, add a **SharePoint — Create new folder** action before this, with error handling set to "Continue" so it doesn't fail if the folder already exists.

---

## Section 11: Update snapshot

**Action:** SharePoint — Create file (or Update file content)  
- **Site Address:** same as above  
- **Folder path:** `/Documents/CPL Snapshots`  
- **File name:** `cpl-snapshot.json`  
- **File content:** `@{string(body('Select_Fields'))}`

This overwrites the previous week's snapshot so next week's diff has fresh data.

---

## Section 12: Dynatrace Business Event

**Action:** HTTP  
- **Method:** POST  
- **URI:** `https://YOUR_ENVIRONMENT_ID.live.dynatrace.com/api/v2/bizevents/ingest`  
- **Headers:**
  - `Authorization`: `Api-Token YOUR_DT_API_TOKEN`  
  - `Content-Type`: `application/json; charset=utf-8`  
- **Body:**
  ```json
  {
    "event.type": "cpl.summary",
    "event.provider": "cpl-weekly",
    "list.id": "F0A7RJAN65A",
    "report.week": "@{formatDateTime(utcNow(),'yyyy-WW')}",
    "items.active": "@{length(body('Filter_Active'))}",
    "items.inprogress": "@{length(body('Filter_InProgress'))}",
    "items.onhold": "@{length(body('Filter_OnHold'))}",
    "items.new": "@{length(body('Filter_New'))}"
  }
  ```

> The API token needs the `bizevents.ingest` scope. Create it in Dynatrace → Settings → Access tokens. Store it in Azure Key Vault, never in the flow definition.

---

## Security checklist

- [ ] Slack client secret → Azure Key Vault (never in flow JSON)
- [ ] Slack access token → stored as a flow variable, not logged
- [ ] Dynatrace API token → Azure Key Vault
- [ ] Rotate the Slack client secret if it was ever in a committed flow export
- [ ] Review who has edit access to the flow — anyone who can edit the flow can read the Key Vault references
- [ ] Turn off the "Save run history" option for sensitive runs if your org requires it

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| HTTP 401 from Slack | Token expired or wrong scope | Check token rotation output; confirm `lists:read` scope |
| `slackLists.items.list` returns `not_allowed` | API in closed beta for your workspace | Contact Slack support; use `slack_read_file` as fallback |
| XPath returns empty string | Field ID mismatch | Dump raw `fields` array in a Compose action and find the correct key |
| Parse JSON fails | List returned no items | Add a Condition before Parse JSON: `@equals(body('HTTP_Fetch_List')?['ok'], true)` |
| Email arrives with blank table | Filter removed all items | Check the filter condition and status option IDs |
| SharePoint Create file fails with 409 | File already exists | Use "Update file content" action instead, or add error handling |
