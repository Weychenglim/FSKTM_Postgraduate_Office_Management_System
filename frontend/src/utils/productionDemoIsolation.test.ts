import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { build, loadEnv } from 'vite';

const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const canaries = {
  VITE_DEMO_ADMIN_PASSWORD: 'PRODUCTION-CANARY-ADMIN-8e32',
  VITE_DEMO_COORDINATOR_PASSWORD: 'PRODUCTION-CANARY-COORD-4f91',
  VITE_DEMO_LECTURER_PASSWORD: 'PRODUCTION-CANARY-LECT-7a26',
  VITE_DEMO_STUDENT_PASSWORD: 'PRODUCTION-CANARY-STUDENT-3d85',
};
const quickLoginCanary = {
  course: 'CANARY-QUICK-COURSE-6a91',
  role: 'Student',
  name: 'CANARY-QUICK-NAME-2f77',
  email: 'canary-quick-91e2@example.test',
  password: 'PRODUCTION-CANARY-QUICK-PASSWORD-4d12',
};
const legacyOwnedBackendFlags = {
  VITE_USE_MOCKS: 'true',
  VITE_USE_SUPERVISOR_BACKEND: 'false',
  VITE_USE_PANEL_BACKEND: 'false',
  VITE_USE_TIMELINE_BACKEND: 'false',
};

async function collectBundleText(directory: string): Promise<string> {
  const entries = await readdir(directory, { withFileTypes: true });
  const contents: string[] = [];

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      contents.push(await collectBundleText(entryPath));
    } else if (/\.(?:css|html|js)$/u.test(entry.name)) {
      contents.push(await readFile(entryPath, 'utf8'));
    }
  }

  return contents.join('\n');
}

async function collectBundlePaths(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const paths: string[] = [];

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      paths.push(...await collectBundlePaths(entryPath));
    } else {
      paths.push(entryPath);
    }
  }

  return paths;
}

const outputDirectory = await mkdtemp(path.join(tmpdir(), 'fsktm-production-security-'));
const previousEnvironment = Object.fromEntries(
  [
    'VITE_ENABLE_DEMO_LOGIN',
    'VITE_QUICK_LOGINS',
    ...Object.keys(canaries),
    ...Object.keys(legacyOwnedBackendFlags),
  ].map((name) => [
    name,
    process.env[name],
  ]),
);

try {
  process.env.VITE_ENABLE_DEMO_LOGIN = 'true';
  process.env.VITE_QUICK_LOGINS = JSON.stringify([quickLoginCanary]);
  Object.assign(process.env, canaries);
  Object.assign(process.env, legacyOwnedBackendFlags);

  const loadedEnvironment = loadEnv('production', frontendRoot, 'VITE_');
  assert.equal(loadedEnvironment.VITE_QUICK_LOGINS, process.env.VITE_QUICK_LOGINS);
  for (const [name, canary] of Object.entries(canaries)) {
    assert.equal(loadedEnvironment[name], canary, `Vite did not load ${name}`);
  }

  await build({
    root: frontendRoot,
    configFile: path.join(frontendRoot, 'vite.config.ts'),
    mode: 'production',
    logLevel: 'silent',
    build: {
      outDir: outputDirectory,
      emptyOutDir: true,
    },
  });

  const bundleText = await collectBundleText(outputDirectory);
  const bundlePaths = await collectBundlePaths(outputDirectory);
  for (const canary of Object.values(canaries)) {
    assert.equal(bundleText.includes(canary), false, `production bundle contains ${canary}`);
  }
  assert.equal(bundleText.includes('dev-demo-console'), false);
  assert.equal(bundleText.includes('Portal Testing Console'), false);
  assert.equal(bundleText.includes('Quick sign-in (testing only)'), false);
  for (const canary of [quickLoginCanary.course, quickLoginCanary.name, quickLoginCanary.email, quickLoginCanary.password]) {
    assert.equal(bundleText.includes(canary), false, `production bundle contains ${canary}`);
  }
  assert.equal(bundleText.includes('click any character role'), false);
  assert.equal(bundleText.includes('DEMO-STUDENT-001'), false);
  assert.equal(bundleText.includes('syazwan.ahmad@mail.um.edu.my'), false,
    'production bundle contains the development registry fixture');
  for (const marksCanary of [
    'MOCK_MARK_RECORDS',
    'MOCK_MARK_RUBRIC_BREAKDOWN',
    'VITE_USE_MARKS_BACKEND',
    'Notify panel members',
  ]) {
    assert.equal(
      bundleText.includes(marksCanary),
      false,
      `production bundle contains legacy Marks content: ${marksCanary}`,
    );
  }
  for (const ownedMockCanary of [
    'MOCK_SUPERVISOR_APPOINTMENTS',
    'MOCK_PANEL_APPOINTMENTS',
    'MOCK_TIMELINE_ENTRIES',
    'VITE_USE_SUPERVISOR_BACKEND',
    'VITE_USE_PANEL_BACKEND',
    'VITE_USE_TIMELINE_BACKEND',
    'Download supervisor appointment forms and research intent',
  ]) {
    assert.equal(
      bundleText.includes(ownedMockCanary),
      false,
      `production bundle contains owned-module mock content: ${ownedMockCanary}`,
    );
  }
  assert.equal(
    bundlePaths.some((filePath) => filePath.endsWith('.map')),
    false,
    'production bundle contains source-map files',
  );
  assert.doesNotMatch(bundleText, /sourceMappingURL/iu);

  const indexHtml = await readFile(path.join(outputDirectory, 'index.html'), 'utf8');
  assert.doesNotMatch(
    indexHtml,
    /<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/iu,
    'production index contains an inline executable script',
  );
} finally {
  for (const [name, value] of Object.entries(previousEnvironment)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
  await rm(outputDirectory, { recursive: true, force: true });
}

console.log('production demo isolation test passed');
