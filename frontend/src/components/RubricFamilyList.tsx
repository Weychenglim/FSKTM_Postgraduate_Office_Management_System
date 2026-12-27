import { TablePagination, useTablePage } from './RequestWorkspacePrimitives';
import React from 'react';
import type {RubricVersion} from '../types';
import {PortalButton, PortalCard, StatusBadge} from './PortalPrimitives';
import {PortalSelect} from './PortalSelect';
import {EmptyState} from './StateViews';

export function rubricFamilies(rubrics: RubricVersion[]) {
  const codes = [...new Set(rubrics.map(row => row.familyCode))];
  return codes.map(code => {
    const versions = rubrics.filter(row => row.familyCode === code).sort((a, b) => b.version - a.version);
    return {code, versions, current: versions.find(row => row.isActive) ?? versions[0]};
  });
}

export type RubricFamilyFilters = {search: string; status: string; page: number; pageSize: number};

export function RubricFamilyList({rubrics, busy, onManage, filters, onFiltersChange}: {rubrics: RubricVersion[]; busy: boolean; onManage: (rubric: RubricVersion) => void; filters: RubricFamilyFilters; onFiltersChange: (filters: RubricFamilyFilters) => void}) {
  const {search, status, page, pageSize} = filters;
  const rows = rubricFamilies(rubrics).filter(({code, current}) =>
    (status === 'all' || Boolean(current.isArchived) === (status === 'archived')) &&
    `${code} ${current.name}`.toLowerCase().includes(search.trim().toLowerCase()));
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const shownPage = Math.min(page, pages);
  return <PortalCard padding="none" className="overflow-hidden">
    <div className="grid gap-4 border-b border-slate-200 p-6 sm:grid-cols-[minmax(0,1fr)_200px]">
      <label className="form-label">Find a rubric family<input id="rubric-family-search" className="form-control form-control-md mt-2" value={search} placeholder="Name or family code" onChange={event => {onFiltersChange({...filters, search: event.target.value, page: 1});}} /></label>
      <label className="form-label">Status<PortalSelect id="rubric-family-status" className="form-control form-control-md mt-2" value={status} onChange={event => {onFiltersChange({...filters, status: event.target.value, page: 1});}}><option value="available">Available families</option><option value="archived">Archived families</option><option value="all">All families</option></PortalSelect></label>
    </div>
    {rows.length ? <div className="rubric-families overflow-x-auto" role="region" aria-label="Rubric families" tabIndex={0}><table role="table" className="data-table [&_th]:px-6 [&_th]:py-4 [&_td]:px-6 [&_td]:py-5">
      <caption className="sr-only">Rubric families</caption>
      <colgroup><col style={{width: '32%'}} /><col style={{width: '17%'}} /><col style={{width: '17%'}} /><col style={{width: '18%'}} /><col style={{width: '16%'}} /></colgroup>
      <thead><tr><th scope="col" className="data-th">Family</th><th scope="col" className="data-th">Current version</th><th scope="col" className="data-th">Setup</th><th scope="col" className="data-th">Usage</th><th scope="col" className="data-th">Action</th></tr></thead>
      <tbody role="rowgroup">{rows.slice((shownPage - 1) * pageSize, shownPage * pageSize).map(({code, current, versions}) => <tr role="row" key={code}>
        <td className="data-td [overflow-wrap:anywhere]"><span className="card-value block">{current.name}</span><span className="card-description mt-1 block">{code}</span></td>
        <td className="data-td">Version {current.version}{current.isArchived ? <span className="mt-2 block"><StatusBadge tone="neutral">Archived</StatusBadge></span> : null}</td>
        <td className="data-td"><StatusBadge tone={current.isReady ? 'success' : 'warning'}>{current.isReady ? 'Ready' : 'Needs setup'}</StatusBadge></td>
        <td className="data-td">{versions.reduce((count, version) => count + (version.usage?.length ?? 0), 0)} evaluation periods</td>
        <td className="data-td"><PortalButton disabled={busy} onClick={() => onManage(current)}>Manage rubric</PortalButton></td>
      </tr>)}</tbody></table></div> : <EmptyState announce title={rubrics.length ? 'No matching rubric families' : 'No rubric families yet'} description={rubrics.length ? 'Change the search or status filter.' : undefined} />}
    <TablePagination page={shownPage} pageCount={pages} total={rows.length} noun="families" singularNoun="family"
      pageSize={pageSize} onPage={page => onFiltersChange({ ...filters, page })}
      onPageSize={size => onFiltersChange({ ...filters, page: 1, pageSize: size })} />
  </PortalCard>;
}

export function RubricVersionHistory({versions, selected, onSelect}: {versions: RubricVersion[]; selected: RubricVersion; onSelect: (row: RubricVersion) => void}) {
  const { rows: visibleVersions, ...versionPagination } = useTablePage(versions, selected.familyCode);
  return <PortalCard padding="none" className="overflow-hidden"><details>
    <summary className="cursor-pointer px-6 py-5 text-sm font-semibold text-slate-800">Version history · {versions.length} {versions.length === 1 ? 'version' : 'versions'}</summary>
    <div className="max-h-96 overflow-auto" role="region" aria-label="Rubric version history" tabIndex={0}>
      <table className="data-table min-w-[600px] [&_th]:px-6 [&_th]:py-4 [&_td]:px-6 [&_td]:py-4">
        <caption className="sr-only">Rubric version history</caption>
        <thead><tr><th scope="col" className="data-th">Version</th><th scope="col" className="data-th">Setup</th><th scope="col" className="data-th">Usage</th><th scope="col" className="data-th">Action</th></tr></thead><tbody>{visibleVersions.map(version => <tr key={version.id}><td className="data-td">Version {version.version}{version.isActive ? ' · Current' : ''}</td><td className="data-td">{version.isReady ? 'Ready' : 'Needs setup'}</td><td className="data-td">{version.usage?.length ?? 0} evaluation periods</td><td className="data-td"><PortalButton disabled={selected.id === version.id} onClick={() => onSelect(version)}>View version {version.version}</PortalButton></td></tr>)}</tbody></table></div>
    <TablePagination {...versionPagination} noun="versions" label="Rubric version history pagination" />
  </details></PortalCard>;
}
