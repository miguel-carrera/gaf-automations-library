---
APPLICATION_ID: inventory-sync-example
VERSION: 1.0.0
RESPONSIBLE: Operations Team
STATUS: Draft
---

**TEMPLATE:** Copy into your automation folder in `uif-automations-library/test/{task_id}/` (for test) or `uif-automations-library/production/{task_id}/` (for production) and fill. Keep in sync with the task-definition and manifest.

# 🎯 OBJECTIVE
Synchronize inventory levels from external data sources (Google Drive spreadsheets exported to S3) to the Unified Source of Truth (PostgreSQL relational_db) to ensure accurate stock levels across all systems. This automation eliminates manual data entry errors and ensures real-time inventory accuracy.

# 🧠 BUSINESS LOGIC (AI GUIDELINES)
- **Primary Input:** CSV file in S3 object_store (products bucket) containing inventory data with columns: sku, product_name, stock_level, price_cents
- **Transformation Rules:** 
  1. Read CSV from object_store using BOTO3 (storage-map.yaml: object_store.access_method)
  2. Validate all required fields (sku, product_name, stock_level, price_cents) are present and non-null
  3. Check file timestamp - if > 24h old, abort and log failure
  4. Transform CSV rows to match relational_db.inventory schema (map columns, ensure data types match)
  5. For each row: UPSERT into relational_db.inventory table (match on sku, update stock_level and updated_at)
  6. Use cache_layer with idempotency key to prevent duplicate runs
- **Hard Constraints:** 
  - Never modify historical records (only update stock_level and updated_at fields)
  - Maximum execution time: 5 minutes
  - Source file must be < 24h old
  - All database writes must validate against schemas/db-tables.sql before execution
- **Final Goal:** All inventory records in relational_db.inventory table reflect the latest stock levels from the source CSV, with updated_at timestamp showing when sync occurred.

# 📈 KPI & IMPACT
| Metric | Baseline (Before) | Target (After) |
| :--- | :--- | :--- |
| **Process Time** | 2 hours/day manual entry | 5 mins/day automated |
| **Accuracy** | 85% (manual errors) | 99% (automated validation) |
| **Data Freshness** | 24-48 hours delay | < 24 hours (daily sync) |

# 🛠️ DATA LINEAGE (USoT)
- **Data Source A:** object_store (S3 bucket: products) - CSV files exported from Google Drive
  - Path pattern: `products/inventory/{YYYY-MM-DD}_inventory.csv`
  - Verification Rule: File timestamp must be < 24h old, file size > 0 bytes
- **Data Source B:** relational_db (PostgreSQL: PrimarySQL) - inventory table
  - Entity: inventory (see data-dictionary.md §1.1)
  - Verification Rule: All records must have valid UUID, sku must be unique, updated_at must be recent
- **Cache Layer:** cache_layer (Redis: FastState) - for idempotency and locks
  - Key pattern: `idempotency:inventory-sync-example:{file_hash}` (TTL: 24h)
  - Lock key: `lock:inventory-sync-example` (TTL: 5m)

# ⚠️ FAILSAFE & ERROR HANDLING
- **Data Inconsistency:** 
  - If source CSV is missing required fields: Log error, set status=failed, notify #ops on Slack, do not update database
  - If source file is > 24h old: Log warning, set status=failed, notify operations team
  - If database connection fails: Retry 3 times with exponential backoff, then create incident report
- **System Failure:** 
  - If script crashes mid-execution: Use cache lock to prevent duplicate runs, log partial progress, notify Task Owner
  - If schema validation fails: Abort transaction, log detailed error, do not update any records
  - Manual fallback: Operations team can manually import CSV via admin interface

# 📑 AUDIT TRAIL
- **Created Date:** 2026-02-20
- **Last Modified:** 2026-02-20
- **Change Notes:** Initial creation following UIF 3-Phase Process. Example task demonstrating inventory synchronization workflow.
