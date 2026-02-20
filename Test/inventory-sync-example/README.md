# Inventory Sync Example Task

This is an **example** automation task demonstrating the UIF (Unified Intelligence Framework) 3-Phase Process and 4-Step Protocol.

## Overview

This task synchronizes inventory levels from external CSV files (stored in S3) to the PostgreSQL database, following the UIF framework principles.

## Files

- `task-definition.md` - Task metadata, purpose, data integration, execution logic, and output specification
- `manifest.yaml` - Technical manifest declaring storage dependencies and failure protocols
- `automation-doc.md` - Business logic, KPIs, data lineage, and error handling documentation
- `inventory_sync.js` - Implementation script following the 4-Step Protocol (Node.js)
- `package.json` - Node.js dependencies

## Setup

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Set environment variables** (from `storage-registry/env-reference-test.md`):
   - `DB_HOST`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_PORT` - PostgreSQL connection
   - `S3_BUCKET_NAME`, `S3_ENDPOINT_URL`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_REGION` - S3 connection
   - `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` - Redis connection
   - `AGENT_ID` - Agent identifier (optional)
   - `AUTOMATION_LOG_DIR` - Log directory path (optional, defaults to `./logs`)

3. **Run the automation:**
   ```bash
   npm start
   # or
   node inventory_sync.js
   ```

## Phase 3: Validation Checklist

Before deploying to production, ensure:

- [ ] **Storage Registry Compliance:** Code uses `storage-map.yaml` for all data access (✅ Verified)
- [ ] **Schema Compliance:** Output matches `schemas/db-tables.sql` and `data-dictionary.md` (✅ Verified)
- [ ] **No Hardcoded Secrets:** All credentials via environment variables (✅ Verified)
- [ ] **Scope Limited:** Only uses declared entities from manifest.yaml (✅ Verified)
- [ ] **Success Criteria:** Tested against SUCCESS_METRIC from task-definition (⏳ Pending test execution)
- [ ] **Failure Protocols:** Error handling tested and documented (✅ Documented in automation-doc.md)
- [ ] **Performance:** Execution time within 5-minute limit (⏳ Pending test execution)

## 4-Step Protocol Implementation

This script follows the UIF 4-Step Protocol:

1. **Identify the Task:** Reads manifest.yaml and task-definition.md (constants at top of script)
2. **Locate the Data:** Consults storage-map.yaml via environment variables for connection details
3. **Understand the Entity:** Uses data-dictionary.md §1.1 for inventory table schema
4. **Validate the Schema:** Validates CSV fields and database writes against schemas before execution

## Logging

Automation runs are logged to file-based logs (per `data-dictionary.md` §2):
- Location: `{AUTOMATION_LOG_DIR}/{task_id}_{timestamp}.json`
- Status values: `running`, `success`, `failed` (from `schemas/allowed-values.md`)

## Notes

- This is an **example** task for demonstration purposes
- Task ID includes "example" suffix: `inventory-sync-example`
- Folder name includes "example": `inventory-sync-example`
- Status is set to `DRAFT` (not `ACTIVE`) until validation passes
