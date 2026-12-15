import type { OfficialSkillsReport, SourceCount } from './types.js';

export function emptySourceCount(sourceKey: string, owner: string, repo: string): SourceCount {
  return {
    sourceKey,
    owner,
    repo,
    discovered: 0,
    hosted: 0,
    link_only: 0,
    source_fetch: 0,
    rejected: 0,
    withdrawn: 0,
    unchanged: 0,
    deduped: 0,
    license_file: 0,
    readme: 0,
    manifest: 0,
    evidence_none: 0,
    updates_pending: 0,
    errors: [],
    rejections: [],
    recorded: [],
    requests: 0,
    deferred: false,
  };
}

export function totalsFor(
  sources: readonly SourceCount[],
  extras: { errors: number; discoveredRepos: number },
): OfficialSkillsReport['totals'] {
  const totals = {
    sources: sources.length,
    discovered: 0,
    hosted: 0,
    link_only: 0,
    rejected: 0,
    withdrawn: 0,
    unchanged: 0,
    deduped: 0,
    updates_pending: 0,
    errors: extras.errors,
    discovered_repos: extras.discoveredRepos,
    distribution: { hosted: 0, link_only: 0, source_fetch: 0 },
    license_evidence: { license_file: 0, readme: 0, manifest: 0, none: 0 },
  };
  for (const source of sources) {
    totals.discovered += source.discovered;
    totals.hosted += source.hosted;
    totals.link_only += source.link_only;
    totals.distribution.source_fetch += source.source_fetch;
    totals.rejected += source.rejected;
    totals.withdrawn += source.withdrawn;
    totals.unchanged += source.unchanged;
    totals.deduped += source.deduped;
    totals.updates_pending += source.updates_pending;
    totals.errors += source.errors.length;
    totals.license_evidence.license_file += source.license_file;
    totals.license_evidence.readme += source.readme;
    totals.license_evidence.manifest += source.manifest;
    totals.license_evidence.none += source.evidence_none;
  }
  totals.distribution.hosted = totals.hosted;
  totals.distribution.link_only = totals.link_only;
  return totals;
}

export function formatOfficialSkillsReport(report: OfficialSkillsReport): string {
  const lines = [
    `# Official skills ingest (${report.mode === 'dry_run' ? 'dry-run' : 'apply'})`,
    '',
    `- feature_enabled: ${report.feature_enabled ? 'yes' : 'no'}`,
    `- started: ${report.started_at}`,
    `- finished: ${report.finished_at}`,
    `- discovered: ${report.totals.discovered}`,
    `- hosted: ${report.totals.hosted}`,
    `- link_only: ${report.totals.link_only}`,
    `- rejected: ${report.totals.rejected}`,
    `- withdrawn: ${report.totals.withdrawn}`,
    `- unchanged: ${report.totals.unchanged}`,
    `- deduped: ${report.totals.deduped}`,
    `- discovered_repos: ${report.totals.discovered_repos}`,
    `- skipped_repos: ${report.skipped_repos?.length ?? 0}`,
    `- errors: ${report.totals.errors}`,
    `- requests_used: ${report.requests_used ?? 0}`,
    `- raw_fetches: ${report.raw_fetches ?? 0}`,
    `- resume: ${report.resume_source_key ?? 'cycle complete'}`,
    '',
    '## Distribution',
    '',
    `- hosted: ${report.totals.distribution.hosted}`,
    `- link_only: ${report.totals.distribution.link_only}`,
    `- source_fetch: ${report.totals.distribution.source_fetch}`,
    `- installable: ${report.totals.distribution.source_fetch}`,
    `- save-only: ${report.totals.distribution.link_only}`,
    `- updates_pending: ${report.totals.updates_pending}`,
    '',
    '## Licence evidence',
    '',
    `- license_file: ${report.totals.license_evidence.license_file}`,
    `- readme: ${report.totals.license_evidence.readme}`,
    `- manifest: ${report.totals.license_evidence.manifest}`,
    `- none: ${report.totals.license_evidence.none}`,
    '',
    '## Sources',
    '',
    '| publisher | discovered | installable | save-only | hosted | rejected | withdrawn | updates | requests | deferred |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  for (const source of report.sources) {
    lines.push(
      `| ${source.owner}/${source.repo} | ${source.discovered} | ${source.source_fetch} | ${source.link_only} | ${source.hosted} | ${source.rejected} | ${source.withdrawn} | ${source.updates_pending} | ${source.requests ?? 0} | ${source.deferred ? 'yes' : 'no'} |`,
    );
    for (const error of source.errors) {
      lines.push(`|  | error | ${error.replace(/\|/g, '/')} |  |  |  |`);
    }
    for (const rejection of source.rejections ?? []) {
      const detail = `${rejection.path}: ${rejection.reason}`.replace(/\|/g, '/');
      lines.push(`|  | rejected | ${detail} |  |  |  |`);
    }
    for (const recorded of source.recorded ?? []) {
      const where =
        recorded.file === recorded.path ? recorded.path : `${recorded.path} (${recorded.file})`;
      const detail = `${where}: ${recorded.code}: ${recorded.context}`.replace(/\|/g, '/');
      lines.push(`|  | recorded | ${detail} |  |  |  |`);
    }
  }
  if ((report.app_matches ?? []).length > 0) {
    lines.push('', '## App matches', '');
    for (const match of report.app_matches) {
      lines.push(
        `- \`${match.slug}\` ${match.relation} \`${match.app_slug}\` (${match.source_key})`,
      );
    }
  }
  if (report.skipped_app_keys.length > 0) {
    lines.push('', '## Skipped app keys', '');
    for (const skipped of report.skipped_app_keys) {
      lines.push(`- \`${skipped.appKey}\` (${skipped.sourceKey}): ${skipped.reason}`);
    }
  }
  if ((report.skipped_repos ?? []).length > 0) {
    lines.push('', '## Skipped repos', '');
    for (const repo of report.skipped_repos ?? []) {
      lines.push(`- ${repo.owner}/${repo.repo}: ${repo.reason}`);
    }
  }
  const deferred = report.sources.filter((source) => source.deferred);
  if (deferred.length > 0) {
    lines.push('', '## Deferred publishers', '');
    for (const source of deferred) {
      lines.push(`- ${source.owner}/${source.repo}`);
    }
  }
  if (report.discovered_repos.length > 0) {
    lines.push('', '## Discovered repos queued for review', '');
    for (const repo of report.discovered_repos) {
      lines.push(
        `- ${repo.owner}/${repo.repo}: official_eligible=${repo.officialEligible ? 'yes' : 'no'} (${repo.reason})`,
      );
    }
  }
  if (report.errors.length > 0) {
    lines.push('', '## Errors', '');
    for (const error of report.errors) {
      lines.push(`- ${error}`);
    }
  }
  lines.push('');
  return lines.join('\n');
}
