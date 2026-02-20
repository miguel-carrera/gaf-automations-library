# inventory-sync-example: Inventory Sync Example Task

**TEMPLATE:** Copy this template into `uif-automations-library/test/{task_id}/task-definition.md` (for test environment) or `uif-automations-library/production/{task_id}/task-definition.md` (for production) and fill for each new task. Map STORAGE_ID and ENTITY to your project's `storage-map.yaml` and `data-dictionary.md`.

## 1. METADATA
- **OWNER**: Operations Team
- **COMPLEXITY_TIER**: MID_COMPLEX
- **STATUS**: DRAFT
- **VERSION**: 1.0.0

---

## 2. PURPOSE_AND_OBJECTIVE
- **BUSINESS_GOAL**: Synchronize inventory levels from external data sources (e.g., Google Drive spreadsheets) to the Unified Source of Truth (relational_db) to ensure accurate stock levels across all systems.
- **SUCCESS_METRIC**: Inventory sync completes within 5 minutes with 99% accuracy. All inventory records updated with timestamp < 24h.

---

## 3. DATA_INTEGRATION (SOURCE_OF_TRUTH)
> **Instruction for Agent**: Map these to `storage-map.yaml` and `data-dictionary.md`.

- **PRIMARY_SOURCE**: 
  - **STORAGE_ID**: object_store
  - **ENTITY**: products (CSV files in S3 bucket)
- **REQUIRED_FIELDS**: [sku, product_name, stock_level, price_cents]
- **DATA_INTEGRITY_CHECK**: Timestamp of source file < 24h old. All required fields present and non-null.

- **DESTINATION**: 
  - **STORAGE_ID**: relational_db
  - **ENTITY**: inventory (table)
- **REQUIRED_FIELDS**: [id, sku, product_name, stock_level, price_cents, updated_at]

---

## 4. EXECUTION_LOGIC
- **TRIGGER**: SCHEDULE (runs daily at 2:00 AM UTC)
- **LOGIC_STEPS**:
  1. FETCH latest inventory CSV from object_store (products bucket)
  2. VALIDATE schema against data-dictionary.md definitions (sku, product_name, stock_level, price_cents)
  3. TRANSFORM CSV data to match relational_db.inventory schema
  4. UPSERT records into relational_db.inventory table (match on sku, update stock_level and updated_at)
  5. LOG execution status to automation log file (status: running → success/failed)
- **HARD_CONSTRAINTS**:
  - Do not modify historical records (only update stock_level and updated_at)
  - Max execution time: 5 minutes
  - If source file is > 24h old, mark as failed and notify operations team
  - Use idempotency key in cache_layer to prevent duplicate runs

---

## 5. OUTPUT_SPECIFICATION
- **DESTINATION_STORAGE_ID**: relational_db
- **DESTINATION_ENTITY**: inventory
- **OUTPUT_FORMAT**: 
  - Updated records in inventory table with new stock_level and updated_at timestamp
  - Automation log entry with status and execution details
  ```json
  {
    "task_id": "inventory-sync-example",
    "status": "success",
    "records_updated": 150,
    "execution_time_seconds": 45,
    "timestamp": "2026-02-20T02:05:00Z"
  }
  ```
