import crypto from "node:crypto";
import { revalidateTag, unstable_cache } from "next/cache";
import { googleSubmissionWindow, isRetryableGoogleStatus, submitGoogleSitemapWithRetry, type GoogleSubmissionResult } from "@/lib/google-submission-schedule";
import { ensureCoreSchema, getSql } from "@/lib/database";
import { getPublishedNews } from "@/lib/news";
import { industryEditions } from "@/lib/industryEditions";
import { getPublishedBlogPosts } from "@/lib/blog";
import { isProductIndexable, productCategoryOptions, productPath, products } from "@/lib/products";
import { PUBLIC_EDITORIAL_TAG } from "@/lib/public-editorial";
import {
  buildSitemapBundle,
  diffSitemapEntries,
  filterPublicIndexableRecords,
  validateSitemapXml,
  type NormalizedSitemapEntry,
  type SitemapEntry,
} from "@/lib/sitemap-core.mjs";

const SITE_URL = "https://www.cowinmotors.com";
const SITEMAP_URL = `${SITE_URL}/sitemap.xml`;
const PUBLIC_SITEMAP_TAG = "public-sitemap-entries";
const CATALOG_UPDATED_AT = process.env.PRODUCT_CATALOG_UPDATED_AT || "2026-08-22T00:00:00+08:00";
const PUBLIC_PAGES_UPDATED_AT = process.env.PUBLIC_PAGES_UPDATED_AT || "2026-08-08T15:30:00+08:00";
const LOCK_TTL_SECONDS = 15 * 60;
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_WEBMASTERS_SCOPE = "https://www.googleapis.com/auth/webmasters";

type SitemapRunOptions = {
  trigger?: string;
  force?: boolean;
  dryRun?: boolean;
  verbose?: boolean;
};

type SitemapState = {
  fingerprint: string;
  dirty: boolean;
  dirtyReason: string;
  lastGeneratedAt: string;
  lastSuccessAt: string;
  manifest: NormalizedSitemapEntry[];
  googleStatus: string;
  googleMessage: string;
  lastGoogleAttemptAt: string;
  lastGoogleSubmissionAt: string;
};

let schemaReady: Promise<boolean> | null = null;
let fallbackState: SitemapState = {
  fingerprint: "",
  dirty: true,
  dirtyReason: "initial generation",
  lastGeneratedAt: "",
  lastSuccessAt: "",
  manifest: [],
  googleStatus: "disabled",
  googleMessage: "",
  lastGoogleAttemptAt: "",
  lastGoogleSubmissionAt: "",
};
let fallbackLock: { owner: string; expiresAt: number } | null = null;

function stablePageEntries(): SitemapEntry[] {
  const paths = ["", "/products", "/headlights", "/tail-lights", "/exhaust", "/wheels", "/support", "/news", "/blog", "/about", "/contact", "/quality-control", "/packaging-shipping", "/fitment-check", "/wholesale-auto-parts-sourcing", "/returns-warranty", "/payment", "/privacy-policy", "/terms", "/track-your-order", "/installation-guidance", "/sourcing-bulk-orders", "/contact-support"];
  return paths.map((pathname) => ({ loc: `${SITE_URL}${pathname}`, lastmod: PUBLIC_PAGES_UPDATED_AT, type: "pages" }));
}

function categoryEntries(): SitemapEntry[] {
  return productCategoryOptions.map((category) => ({
    loc: `${SITE_URL}/${category.slug}`,
    lastmod: CATALOG_UPDATED_AT,
    type: "categories",
  }));
}

function productEntries(): SitemapEntry[] {
  const records = products
    .filter(isProductIndexable)
    .map((product) => ({
      loc: `${SITE_URL}${productPath(product)}`,
      canonical: `${SITE_URL}${productPath(product)}`,
      lastmod: String(product.updatedAt || CATALOG_UPDATED_AT),
      type: "products" as const,
      status: String(product.status || ""),
      published: true,
      noindex: false,
      httpStatus: 200,
    }));
  return filterPublicIndexableRecords(records, SITE_URL).map(({ loc, lastmod, type }) => ({ loc, lastmod, type }));
}

export async function collectSitemapEntries(): Promise<SitemapEntry[]> {
  const [articles, blogArticles] = await Promise.all([getPublishedNews({ limit: 50_000, indexableOnly: true }), getPublishedBlogPosts({ limit: 50_000 })]);
  const postEntries: SitemapEntry[] = articles.map((article) => ({
    loc: `${SITE_URL}/news/${article.slug}`,
    lastmod: article.updatedAt || article.publishedAt,
    type: "posts",
  }));
  const blogEntries: SitemapEntry[] = blogArticles.map((article) => ({
    loc: `${SITE_URL}/blog/${article.slug}`,
    lastmod: article.updatedAt || article.publishedAt,
    type: "posts",
  }));
  return [...stablePageEntries(), ...categoryEntries(), ...productEntries(), ...postEntries, ...blogEntries];
}

export async function getSitemapBundle() {
  return buildSitemapBundle(await collectSitemapEntries(), SITE_URL, { maxUrls: 300 });
}

// Share the same public snapshot across the index and all sitemap shards.
// Maintenance and Search Console submission still use the uncached bundle.
// A code-published article bypasses the CMS invalidation hook.
const editionRevision = crypto.createHash("sha256")
  .update(JSON.stringify(industryEditions.map(({ slug, updatedAt }) => [slug, updatedAt])))
  .digest("hex");
const getPublicSitemapEntries = unstable_cache(collectSitemapEntries, [PUBLIC_SITEMAP_TAG, editionRevision], {
  revalidate: 7200,
  tags: [PUBLIC_SITEMAP_TAG],
});

export async function getPublicSitemapBundle() {
  return buildSitemapBundle(await getPublicSitemapEntries(), SITE_URL, { maxUrls: 300 });
}

export async function getSitemapDocument(file: string) {
  if (!/^(pages|categories|products|posts)-[1-9]\d*\.xml$/.test(file)) return null;
  const bundle = await getPublicSitemapBundle();
  return bundle.documents.get(file) || null;
}

export async function ensureSitemapSchema() {
  const sql = getSql();
  if (!sql) return false;
  if (!schemaReady) {
    schemaReady = (async () => {
      await ensureCoreSchema();
      await sql`
        CREATE TABLE IF NOT EXISTS cowin_sitemap_state (
          id TEXT PRIMARY KEY,
          fingerprint TEXT NOT NULL DEFAULT '',
          dirty BOOLEAN NOT NULL DEFAULT TRUE,
          dirty_reason TEXT NOT NULL DEFAULT '',
          last_generated_at TIMESTAMPTZ,
          last_success_at TIMESTAMPTZ,
          manifest JSONB NOT NULL DEFAULT '[]'::jsonb,
          google_status TEXT NOT NULL DEFAULT 'disabled',
          google_message TEXT NOT NULL DEFAULT '',
          last_google_submission_at TIMESTAMPTZ,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
      await sql`ALTER TABLE cowin_sitemap_state ADD COLUMN IF NOT EXISTS last_google_submission_at TIMESTAMPTZ`;
      await sql`
        INSERT INTO cowin_sitemap_state (id, dirty, dirty_reason)
        VALUES ('primary', TRUE, 'initial generation')
        ON CONFLICT (id) DO NOTHING
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS cowin_sitemap_locks (
          id TEXT PRIMARY KEY,
          owner TEXT NOT NULL,
          acquired_at TIMESTAMPTZ NOT NULL,
          expires_at TIMESTAMPTZ NOT NULL
        )
      `;
      await sql`
        CREATE TABLE IF NOT EXISTS cowin_sitemap_runs (
          id TEXT PRIMARY KEY,
          trigger_type TEXT NOT NULL,
          status TEXT NOT NULL,
          started_at TIMESTAMPTZ NOT NULL,
          completed_at TIMESTAMPTZ,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          force_run BOOLEAN NOT NULL DEFAULT FALSE,
          dry_run BOOLEAN NOT NULL DEFAULT FALSE,
          submit_requested BOOLEAN NOT NULL DEFAULT FALSE,
          total_urls INTEGER NOT NULL DEFAULT 0,
          success_count INTEGER NOT NULL DEFAULT 0,
          skipped_count INTEGER NOT NULL DEFAULT 0,
          error_count INTEGER NOT NULL DEFAULT 0,
          files JSONB NOT NULL DEFAULT '[]'::jsonb,
          added_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
          modified_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
          removed_urls JSONB NOT NULL DEFAULT '[]'::jsonb,
          google_status TEXT NOT NULL DEFAULT 'disabled',
          google_message TEXT NOT NULL DEFAULT '',
          error_message TEXT NOT NULL DEFAULT ''
        )
      `;
      await sql`
        CREATE INDEX IF NOT EXISTS cowin_sitemap_runs_google_status_completed_at_idx
        ON cowin_sitemap_runs (google_status, completed_at DESC)
      `;
      return true;
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

async function readState(): Promise<SitemapState> {
  const sql = getSql();
  if (!sql) return fallbackState;
  await ensureSitemapSchema();
  const rows = await sql`
    SELECT fingerprint, dirty, dirty_reason, last_generated_at, last_success_at, manifest, google_status, google_message,
      GREATEST(
        CASE WHEN google_status = 'success' THEN last_google_submission_at END,
        (SELECT completed_at FROM cowin_sitemap_runs WHERE google_status = 'success' AND submit_requested AND completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT 1)
      ) AS last_google_submission_at,
      (SELECT MAX(completed_at) FROM cowin_sitemap_runs WHERE submit_requested) AS last_google_attempt_at
    FROM cowin_sitemap_state WHERE id = 'primary' LIMIT 1
  ` as Array<{
    fingerprint: string; dirty: boolean; dirty_reason: string; last_generated_at: Date | string | null;
    last_success_at: Date | string | null; manifest: NormalizedSitemapEntry[] | string; google_status: string; google_message: string;
    last_google_submission_at: Date | string | null;
    last_google_attempt_at: Date | string | null;
  }>;
  const row = rows[0];
  const manifest = typeof row?.manifest === "string" ? JSON.parse(row.manifest) : row?.manifest;
  return {
    fingerprint: row?.fingerprint || "",
    dirty: row?.dirty ?? true,
    dirtyReason: row?.dirty_reason || "",
    lastGeneratedAt: row?.last_generated_at ? new Date(row.last_generated_at).toISOString() : "",
    lastSuccessAt: row?.last_success_at ? new Date(row.last_success_at).toISOString() : "",
    manifest: Array.isArray(manifest) ? manifest : [],
    googleStatus: row?.google_status || "disabled",
    googleMessage: row?.google_message || "",
    lastGoogleAttemptAt: row?.last_google_attempt_at ? new Date(row.last_google_attempt_at).toISOString() : "",
    lastGoogleSubmissionAt: row?.last_google_submission_at ? new Date(row.last_google_submission_at).toISOString() : "",
  };
}

function cleanPrivateKey(value = "") {
  return value.trim().replace(/\\n/g, "\n");
}

function base64UrlJson(value: unknown) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

/** Submit only the canonical sitemap through the official Search Console API. */
async function submitSitemapToGoogle(): Promise<GoogleSubmissionResult> {
  const clientEmail = process.env.GOOGLE_CLIENT_EMAIL?.trim();
  const privateKey = cleanPrivateKey(process.env.GOOGLE_PRIVATE_KEY);
  const siteUrl = process.env.GOOGLE_SEARCH_CONSOLE_SITE_URL?.trim() || `${SITE_URL}/`;
  if (!clientEmail || !privateKey) {
    return { status: "not-configured", message: "Google Search Console service-account credentials are not configured." };
  }

  const now = Math.floor(Date.now() / 1000);
  const unsigned = [
    base64UrlJson({ alg: "RS256", typ: "JWT" }),
    base64UrlJson({ iss: clientEmail, scope: GOOGLE_WEBMASTERS_SCOPE, aud: GOOGLE_TOKEN_URL, iat: now, exp: now + 3600 }),
  ].join(".");
  const signature = crypto.createSign("RSA-SHA256").update(unsigned).sign(privateKey, "base64url");
  const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    signal: AbortSignal.timeout(6000),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${signature}` }),
  });
  const tokenPayload = await tokenResponse.json().catch(() => ({})) as { access_token?: string };
  if (!tokenResponse.ok || !tokenPayload.access_token) {
    return { status: "failed", message: `Google OAuth did not issue a token (HTTP ${tokenResponse.status}).`, retryable: isRetryableGoogleStatus(tokenResponse.status) && !tokenResponse.headers.has("retry-after") };
  }

  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(SITEMAP_URL)}`;
  const response = await fetch(endpoint, {
    method: "PUT",
    signal: AbortSignal.timeout(6000),
    headers: { Authorization: `Bearer ${tokenPayload.access_token}` },
  });
  if (!response.ok) {
    return { status: "failed", message: `Search Console did not accept the sitemap (HTTP ${response.status}).`, retryable: isRetryableGoogleStatus(response.status) && !response.headers.has("retry-after") };
  }
  return { status: "success", message: "Search Console accepted the canonical sitemap submission." };
}

export async function markSitemapDirty(reason = "content changed") {
  revalidateTag(PUBLIC_EDITORIAL_TAG);
  revalidateTag(PUBLIC_SITEMAP_TAG);
  const sql = getSql();
  if (!sql) {
    fallbackState = { ...fallbackState, dirty: true, dirtyReason: reason };
    return;
  }
  await ensureSitemapSchema();
  await sql`
    UPDATE cowin_sitemap_state
    SET dirty = TRUE, dirty_reason = ${reason}, updated_at = NOW()
    WHERE id = 'primary'
  `;
}

async function acquireLock(owner: string) {
  const sql = getSql();
  if (!sql) {
    if (fallbackLock && fallbackLock.expiresAt > Date.now()) return false;
    fallbackLock = { owner, expiresAt: Date.now() + LOCK_TTL_SECONDS * 1000 };
    return true;
  }
  await ensureSitemapSchema();
  const rows = await sql`
    INSERT INTO cowin_sitemap_locks (id, owner, acquired_at, expires_at)
    VALUES ('primary', ${owner}, NOW(), NOW() + (${LOCK_TTL_SECONDS} * INTERVAL '1 second'))
    ON CONFLICT (id) DO UPDATE
      SET owner = EXCLUDED.owner, acquired_at = EXCLUDED.acquired_at, expires_at = EXCLUDED.expires_at
      WHERE cowin_sitemap_locks.expires_at < NOW()
    RETURNING owner
  ` as { owner: string }[];
  return rows[0]?.owner === owner;
}

async function releaseLock(owner: string) {
  const sql = getSql();
  if (!sql) {
    if (fallbackLock?.owner === owner) fallbackLock = null;
    return;
  }
  await sql`DELETE FROM cowin_sitemap_locks WHERE id = 'primary' AND owner = ${owner}`;
}

async function saveRun(run: Record<string, unknown>) {
  const sql = getSql();
  if (!sql) return;
  await ensureSitemapSchema();
  await sql`
    INSERT INTO cowin_sitemap_runs (
      id, trigger_type, status, started_at, completed_at, duration_ms, force_run, dry_run, submit_requested,
      total_urls, success_count, skipped_count, error_count, files, added_urls, modified_urls, removed_urls,
      google_status, google_message, error_message
    ) VALUES (
      ${run.id}, ${run.trigger}, ${run.status}, ${run.startedAt}, ${run.completedAt || null}, ${run.durationMs || 0},
      ${run.force || false}, ${run.dryRun || false}, ${run.submit || false}, ${run.totalUrls || 0}, ${run.successCount || 0},
      ${run.skippedCount || 0}, ${run.errorCount || 0}, ${JSON.stringify(run.files || [])}::jsonb,
      ${JSON.stringify(run.added || [])}::jsonb, ${JSON.stringify(run.modified || [])}::jsonb,
      ${JSON.stringify(run.removed || [])}::jsonb, ${run.googleStatus || "disabled"}, ${run.googleMessage || ""},
      ${run.errorMessage || ""}
    )
    ON CONFLICT (id) DO UPDATE SET
      status = EXCLUDED.status, completed_at = EXCLUDED.completed_at, duration_ms = EXCLUDED.duration_ms,
      total_urls = EXCLUDED.total_urls, success_count = EXCLUDED.success_count, skipped_count = EXCLUDED.skipped_count,
      error_count = EXCLUDED.error_count, files = EXCLUDED.files, added_urls = EXCLUDED.added_urls,
      modified_urls = EXCLUDED.modified_urls, removed_urls = EXCLUDED.removed_urls, google_status = EXCLUDED.google_status,
      google_message = EXCLUDED.google_message, error_message = EXCLUDED.error_message
  `;
  await sql`
    INSERT INTO cowin_sync_jobs (id, job_type, status, scheduled_at, started_at, completed_at, retry_count, error_message, metadata)
    VALUES (${run.id}, 'sitemap-maintenance', ${run.status === "success" || run.status === "unchanged" ? "正常" : run.status},
      ${run.startedAt}, ${run.startedAt}, ${run.completedAt || null}, ${run.retryCount || 0}, ${run.errorMessage || ""},
      ${JSON.stringify({ trigger: run.trigger, totalUrls: run.totalUrls, files: run.files, googleStatus: run.googleStatus })}::jsonb)
    ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, completed_at = EXCLUDED.completed_at,
      error_message = EXCLUDED.error_message, metadata = EXCLUDED.metadata
  `;
}

export async function runSitemapMaintenance(options: SitemapRunOptions = {}) {
  const started = Date.now();
  const owner = crypto.randomUUID();
  const run = {
    id: owner,
    trigger: options.trigger || "manual",
    status: "running",
    startedAt: new Date(started).toISOString(),
    completedAt: "",
    durationMs: 0,
    force: Boolean(options.force),
    dryRun: Boolean(options.dryRun),
    submit: false,
    retryCount: 0,
    totalUrls: 0,
    successCount: 0,
    skippedCount: 0,
    errorCount: 0,
    files: [] as Array<{ file: string; urlCount: number; bytes: number }>,
    added: [] as string[],
    modified: [] as string[],
    removed: [] as string[],
    googleStatus: "unchanged",
    googleMessage: "",
    errorMessage: "",
  };
  if (!(await acquireLock(owner))) return { ok: false as const, locked: true, message: "Another Sitemap task is already running." };
  try {
    const state = await readState();
    const bundle = await getSitemapBundle();
    if (!validateSitemapXml(bundle.indexXml, "sitemapindex")) throw new Error("Generated Sitemap index XML is invalid.");
    for (const [file, xml] of bundle.documents) {
      if (!validateSitemapXml(xml, "urlset")) throw new Error(`Generated Sitemap XML is invalid: ${file}`);
    }
    const diff = diffSitemapEntries(state.manifest, bundle.entries);
    const changed = options.force || state.dirty || state.fingerprint !== bundle.fingerprint || !state.lastSuccessAt;
    run.totalUrls = bundle.entries.length;
    run.successCount = bundle.entries.length;
    run.skippedCount = bundle.errors.length;
    run.errorCount = bundle.errors.length;
    run.files = bundle.indexItems.map(({ file, urlCount, bytes }) => ({ file, urlCount, bytes }));
    run.added = diff.added;
    run.modified = diff.modified;
    run.removed = diff.removed;
    const submissionWindow = googleSubmissionWindow(new Date(), state.lastGoogleSubmissionAt);
    if (!options.dryRun && submissionWindow.eligible) {
      run.submit = true;
      const google = await submitGoogleSitemapWithRetry(submitSitemapToGoogle);
      run.googleStatus = google.status;
      run.googleMessage = google.message;
      run.retryCount = google.retries;
    } else if (!options.dryRun) {
      run.googleStatus = "throttled";
      run.googleMessage = `Google Sitemap submission runs once each Monday (Asia/Shanghai). Next scheduled at ${submissionWindow.nextScheduledAt}.`;
    } else {
      run.googleStatus = "unchanged";
      run.googleMessage = "Dry run; no external submission was made.";
    }
    run.status = options.dryRun ? "dry-run" : changed ? "success" : "unchanged";
    if (run.googleStatus === "failed" || run.googleStatus === "not-configured") {
      run.status = "partial-success";
      run.errorMessage = run.googleMessage;
    }
    run.completedAt = new Date().toISOString();
    run.durationMs = Date.now() - started;
    const acceptedAt = run.googleStatus === "success" ? run.completedAt : state.lastGoogleSubmissionAt;
    if (!options.dryRun) {
      const sql = getSql();
      if (sql) {
        await sql`
          UPDATE cowin_sitemap_state SET fingerprint = ${bundle.fingerprint}, dirty = FALSE, dirty_reason = '',
            last_generated_at = NOW(), last_success_at = NOW(), manifest = ${JSON.stringify(bundle.entries)}::jsonb,
            google_status = ${run.googleStatus}, google_message = ${run.googleMessage},
            last_google_submission_at = ${acceptedAt || null}, updated_at = NOW()
          WHERE id = 'primary'
        `;
      } else {
        fallbackState = {
          fingerprint: bundle.fingerprint, dirty: false, dirtyReason: "", lastGeneratedAt: run.completedAt,
          lastSuccessAt: run.completedAt, manifest: bundle.entries, googleStatus: run.googleStatus, googleMessage: run.googleMessage,
          lastGoogleAttemptAt: run.submit ? run.completedAt : state.lastGoogleAttemptAt,
          lastGoogleSubmissionAt: acceptedAt,
        };
      }
    }
    await saveRun(run);
    console.log(JSON.stringify({ level: "info", message: "Sitemap maintenance completed", ...run, added: run.added.length, modified: run.modified.length, removed: run.removed.length }));
    return {
      ok: true as const,
      locked: false,
      changed: Boolean(changed),
      ...run,
      addedCount: run.added.length,
      modifiedCount: run.modified.length,
      removedCount: run.removed.length,
      added: options.verbose ? run.added : run.added.slice(0, 20),
      modified: options.verbose ? run.modified : run.modified.slice(0, 20),
      removed: options.verbose ? run.removed : run.removed.slice(0, 20),
    };
  } catch (error) {
    run.status = "failed";
    run.errorMessage = error instanceof Error ? error.message : String(error);
    run.errorCount += 1;
    run.completedAt = new Date().toISOString();
    run.durationMs = Date.now() - started;
    await saveRun(run).catch(() => undefined);
    console.error(JSON.stringify({ level: "error", message: "Sitemap maintenance failed", runId: run.id, error: run.errorMessage, durationMs: run.durationMs }));
    throw error;
  } finally {
    await releaseLock(owner);
  }
}

export async function getSitemapStatus() {
  const { manifest, ...state } = await readState();
  const sql = getSql();
  if (!sql) return { state, urlCount: manifest.length, runs: [], siteUrl: SITE_URL, sitemapUrl: SITEMAP_URL };
  await ensureSitemapSchema();
  const runs = await sql`
    SELECT id, trigger_type, status, started_at, completed_at, duration_ms, total_urls, success_count, skipped_count,
      error_count, files, added_urls, modified_urls, removed_urls, google_status, google_message, error_message
    FROM cowin_sitemap_runs ORDER BY started_at DESC LIMIT 30
  `;
  return { state, urlCount: manifest.length, runs, siteUrl: SITE_URL, sitemapUrl: SITEMAP_URL };
}
