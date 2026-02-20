#!/usr/bin/env node
/**
 * Inventory Sync Example Task
 * Following UIF 4-Step Protocol:
 * 1. Identify the Task (Read manifest and task-definition)
 * 2. Locate the Data (Consult storage-map.yaml)
 * 3. Understand the Entity (Use data-dictionary.md)
 * 4. Validate the Schema (Check against schemas before reading/writing)
 */

const { S3Client, ListObjectsV2Command, GetObjectCommand } = require('@aws-sdk/client-s3');
const { Pool } = require('pg');
const redis = require('redis');
const { parse } = require('csv-parse/sync');
const crypto = require('crypto');
const fs = require('fs').promises;
const path = require('path');

// Step 1: Identify the Task
const TASK_ID = 'inventory-sync-example';
const TASK_NAME = 'Inventory Sync Example Task';

// Step 2: Locate the Data (from storage-map.yaml)
// Storage nodes are defined in storage-registry/storage-map.yaml
// - relational_db: PostgreSQL (PrimarySQL)
// - object_store: S3 compatible (MediaVault)
// - cache_layer: Redis (FastState)

/**
 * Connect to PostgreSQL using env vars from storage-map.yaml
 */
function getDbConnection() {
  return new Pool({
    host: process.env.DB_HOST,
    database: process.env.DB_NAME || 'uif_db',
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '5432', 10),
  });
}

/**
 * Connect to S3 using env vars from storage-map.yaml
 */
function getS3Client() {
  return new S3Client({
    endpoint: process.env.S3_ENDPOINT_URL,
    region: process.env.S3_REGION || 'us-east-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  });
}

/**
 * Connect to Redis using env vars from storage-map.yaml
 */
async function getRedisClient() {
  const client = redis.createClient({
    socket: {
      host: process.env.REDIS_HOST || 'localhost',
      port: parseInt(process.env.REDIS_PORT || '6379', 10),
    },
    password: process.env.REDIS_PASSWORD,
  });
  
  await client.connect();
  return client;
}

/**
 * Log automation run to file-based log system.
 * Status values must match schemas/allowed-values.md: running, success, failed
 */
async function logAutomationRun(status, errorMessage = null, extraData = {}) {
  const now = new Date().toISOString();
  const logEntry = {
    agent_id: process.env.AGENT_ID || 'inventory-sync-agent',
    task_name: TASK_NAME,
    task_id: TASK_ID,
    status: status,
    created_at: now,
    ...extraData,
  };

  if (status === 'success' || status === 'failed') {
    logEntry.completed_at = now;
  }

  if (errorMessage) {
    logEntry.error_message = errorMessage;
  }

  // Write to log file (file-based logging per data-dictionary.md §2)
  const logDir = process.env.AUTOMATION_LOG_DIR || './logs';
  await fs.mkdir(logDir, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
  const logFile = path.join(logDir, `${TASK_ID}_${timestamp}.json`);

  await fs.writeFile(logFile, JSON.stringify(logEntry, null, 2));

  return logEntry;
}

/**
 * Check if this file has already been processed using cache_layer idempotency pattern.
 * Key pattern: idempotency:{task_id}:{payload_hash} (TTL: 24h)
 */
async function checkIdempotency(redisClient, fileHash) {
  const key = `idempotency:${TASK_ID}:${fileHash}`;
  const exists = await redisClient.exists(key);
  
  if (exists) {
    return true; // Already processed
  }
  
  await redisClient.setEx(key, 86400, 'processed'); // TTL: 24h
  return false;
}

/**
 * Acquire processing lock to prevent duplicate runs.
 * Key pattern: lock:{task_id} (TTL: 5m)
 */
async function acquireLock(redisClient) {
  const key = `lock:${TASK_ID}`;
  // Use SET with NX (only if not exists) and EX (expiration)
  // Returns "OK" if set, null if key already exists
  const result = await redisClient.set(key, 'locked', {
    EX: 300, // TTL: 5m
    NX: true, // Only set if not exists
  });
  
  return result === 'OK' || result === true;
}

/**
 * Release processing lock
 */
async function releaseLock(redisClient) {
  const key = `lock:${TASK_ID}`;
  await redisClient.del(key);
}

/**
 * Step 2: Locate the Data
 * Find the latest inventory CSV file in S3 bucket.
 * Path pattern: products/inventory/{YYYY-MM-DD}_inventory.csv
 */
async function getLatestInventoryFile(s3Client, bucketName) {
  try {
    const prefix = 'products/inventory/';
    const command = new ListObjectsV2Command({
      Bucket: bucketName,
      Prefix: prefix,
    });

    const response = await s3Client.send(command);

    if (!response.Contents || response.Contents.length === 0) {
      return null;
    }

    // Get most recent file
    const files = response.Contents.sort((a, b) => 
      new Date(b.LastModified) - new Date(a.LastModified)
    );
    const latestFile = files[0];

    // Check if file is < 24h old (data integrity check)
    const fileAge = Date.now() - new Date(latestFile.LastModified).getTime();
    const hours24 = 24 * 60 * 60 * 1000;
    
    if (fileAge > hours24) {
      return null; // File too old
    }

    return {
      key: latestFile.Key,
      lastModified: latestFile.LastModified,
      size: latestFile.Size,
    };
  } catch (error) {
    console.error('Error listing S3 files:', error);
    return null;
  }
}

/**
 * Download CSV from S3 and parse it.
 * Step 3: Understand the Entity (from data-dictionary.md)
 * Required fields: sku, product_name, stock_level, price_cents
 */
async function downloadAndParseCsv(s3Client, bucketName, fileKey) {
  try {
    const command = new GetObjectCommand({
      Bucket: bucketName,
      Key: fileKey,
    });

    const response = await s3Client.send(command);
    const csvContent = await response.Body.transformToString();

    const records = parse(csvContent, {
      columns: true,
      skip_empty_lines: true,
    });

    const requiredFields = ['sku', 'product_name', 'stock_level', 'price_cents'];
    const validRecords = [];

    for (const row of records) {
      // Validate required fields
      if (!requiredFields.every(field => row[field] && row[field].trim())) {
        continue; // Skip invalid rows
      }

      validRecords.push({
        sku: row.sku.trim(),
        product_name: row.product_name.trim(),
        stock_level: parseInt(row.stock_level, 10),
        price_cents: parseInt(row.price_cents, 10),
      });
    }

    return validRecords;
  } catch (error) {
    console.error('Error downloading/parsing CSV:', error);
    throw error;
  }
}

/**
 * Step 4: Validate the Schema (check against schemas before writing)
 * Upsert records into relational_db.inventory table.
 * Schema from data-dictionary.md §1.1:
 * - id (UUID, auto-generated)
 * - sku (VARCHAR(50))
 * - product_name (TEXT)
 * - stock_level (INT)
 * - price_cents (INT)
 * - metadata (JSONB)
 * - updated_at (TIMESTAMPTZ, auto-updated)
 */
async function upsertInventoryRecords(dbPool, records) {
  const client = await dbPool.connect();
  
  try {
    await client.query('BEGIN');

    // Upsert query: match on sku, update stock_level and updated_at
    const query = `
      INSERT INTO inventory (sku, product_name, stock_level, price_cents, updated_at)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (sku) 
      DO UPDATE SET 
        stock_level = EXCLUDED.stock_level,
        updated_at = EXCLUDED.updated_at
    `;

    const now = new Date();
    let recordsUpdated = 0;

    for (const record of records) {
      await client.query(query, [
        record.sku,
        record.product_name,
        record.stock_level,
        record.price_cents,
        now,
      ]);
      recordsUpdated++;
    }

    await client.query('COMMIT');
    return recordsUpdated;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Main execution flow following UIF 4-Step Protocol
 */
async function main() {
  const startTime = Date.now();
  
  // Log start
  await logAutomationRun('running');
  
  let redisClient = null;
  let dbPool = null;

  try {
    // Initialize connections
    redisClient = await getRedisClient();
    const s3Client = getS3Client();
    dbPool = getDbConnection();

    const bucketName = process.env.S3_BUCKET_NAME;

    if (!bucketName) {
      throw new Error('S3_BUCKET_NAME environment variable is required');
    }

    // Acquire lock
    const lockAcquired = await acquireLock(redisClient);
    if (!lockAcquired) {
      const errorMsg = 'Another instance is already running';
      await logAutomationRun('failed', errorMsg);
      return;
    }

    try {
      // Step 2: Locate the Data
      const latestFile = await getLatestInventoryFile(s3Client, bucketName);
      if (!latestFile) {
        const errorMsg = 'No recent inventory file found (< 24h old)';
        await logAutomationRun('failed', errorMsg);
        return;
      }

      // Check idempotency
      const fileHash = crypto.createHash('sha256').update(latestFile.key).digest('hex');
      const alreadyProcessed = await checkIdempotency(redisClient, fileHash);
      
      if (alreadyProcessed) {
        await logAutomationRun('success', null, {
          message: 'File already processed (idempotency check)',
          records_updated: 0,
        });
        return;
      }

      // Step 3: Understand the Entity & Step 4: Validate Schema
      const records = await downloadAndParseCsv(s3Client, bucketName, latestFile.key);

      if (!records || records.length === 0) {
        const errorMsg = 'No valid records found in CSV';
        await logAutomationRun('failed', errorMsg);
        return;
      }

      // Upsert to database
      const recordsUpdated = await upsertInventoryRecords(dbPool, records);

      const executionTime = (Date.now() - startTime) / 1000;

      // Log success
      await logAutomationRun('success', null, {
        records_updated: recordsUpdated,
        execution_time_seconds: executionTime,
        file_key: latestFile.key,
      });

      console.log(
        `Successfully synced ${recordsUpdated} inventory records in ${executionTime.toFixed(2)} seconds`
      );
    } finally {
      // Always release lock
      if (redisClient) {
        await releaseLock(redisClient);
      }
    }
  } catch (error) {
    const errorMsg = error.message || String(error);
    await logAutomationRun('failed', errorMsg);
    console.error('Error:', errorMsg);
    throw error;
  } finally {
    // Cleanup connections
    if (redisClient) {
      await redisClient.quit();
    }
    if (dbPool) {
      await dbPool.end();
    }
  }
}

// Run if executed directly
if (require.main === module) {
  main().catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });
}

module.exports = { main };
