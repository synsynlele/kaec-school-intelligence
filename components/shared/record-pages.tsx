"use client";

import { cloneElement, Fragment, isValidElement, useState, type CSSProperties, type ReactElement, type ReactNode } from "react";
import { RecordListPagination, type RecordPageSize } from "./record-list-pagination";

export function recordPageBounds(count: number, page: number, pageSize: RecordPageSize) {
  const safePage = Math.max(1, Math.min(page, Math.ceil(count / pageSize)));
  const start = (safePage - 1) * pageSize;
  return { page: safePage, start, end: Math.min(start + pageSize, count) };
}

// Track identity/order, not mutable row contents (e.g. edited marks or credentials).
function recordKey(item: unknown, index: number): string {
  if (typeof item === "string" || typeof item === "number") return String(item);
  if (item && typeof item === "object") {
    const row = item as Record<string, unknown>;
    const identity = ["id","learner_id","student_id","user_id","teacher_id","school_id","class_id","subject_id","lesson_id","resource_id","work_id","delivery_id","request_id","invite_id","objective_id","curriculum_objective_node_id","source_id","position","day","class_name","subject_name","school_name","name","title","label","key"]
      .map(key => row[key]).find(value => typeof value === "string" || typeof value === "number");
    if (identity !== undefined) return String(identity);
  }
  return String(index);
}

export function useRecordPage<T>(records: readonly T[] | null | undefined, resetKey = "", defaultSize: RecordPageSize = 20) {
  const items = records ?? [];
  const identity = JSON.stringify([resetKey, items.map(recordKey)]);
  const [state, setState] = useState({ identity, page: 1, size: defaultSize });
  // A changed filter/order or roster starts at the first page; row editing does not.
  const changed = state.identity !== identity;
  if (changed) setState({ ...state, identity, page: 1 });
  const bounds = recordPageBounds(items.length, changed ? 1 : state.page, state.size);
  return {
    ...bounds,
    pageSize: state.size,
    rows: items.slice(bounds.start, bounds.end),
    setPage: (page: number) => setState(old => ({ ...old, identity, page })),
    setPageSize: (size: RecordPageSize) => setState({ identity, page: 1, size }),
  };
}

/** Paginate already loaded, authorized rows. No fetches, sorting, or selection changes. */
export function RecordPages<T>({
  items, render, resetKey, tableColumns, listItem = false, keepMounted = false, defaultSize = 20,
}: {
  items: readonly T[] | null | undefined;
  render: (item: T, index: number) => ReactNode;
  resetKey?: string;
  tableColumns?: number;
  defaultSize?: RecordPageSize;
  listItem?: boolean;
  /** Preserve input drafts on screens with row-local or uncontrolled form state. */
  keepMounted?: boolean;
}) {
  const all = items ?? [];
  const view = useRecordPage(all, resetKey, defaultSize);
  const pager = all.length > 10 ? <RecordListPagination compact page={view.page} pageSize={view.pageSize}
    totalItems={all.length} onPageChange={view.setPage} onPageSizeChange={view.setPageSize} /> : null;
  const control = pager ? tableColumns ? <tr className="print:hidden"><td colSpan={tableColumns} className="p-2"><div className="w-full max-w-[calc(100vw-5rem)] sm:max-w-none">{pager}</div></td></tr> :
    listItem ? <li className="list-none p-2 print:hidden">{pager}</li> :
    <div className="col-span-full my-2 min-w-0 print:hidden">{pager}</div> : null;
  return <>
    {control}
    {keepMounted ? all.map((item, index) => {
      const shown = index >= view.start && index < view.end;
      const row = render(item, index);
      if ((tableColumns || (listItem && isValidElement(row) && row.type === "li")) && isValidElement(row)) {
        const element = row as ReactElement<{style?: CSSProperties;hidden?: boolean}>;
        return cloneElement(element, { key: element.key ?? recordKey(item,index), hidden: !shown || element.props.hidden, style: shown ? element.props.style : { ...element.props.style, display: "none" } });
      }
      // Forms remain mounted and unsaved text survives paging; hidden rows cannot be focused.
      const key = isValidElement(row) ? row.key ?? recordKey(item,index) : recordKey(item,index);
      return listItem
        ? <li hidden={!shown} key={key} style={shown ? undefined : {display:"none"}}>{row}</li>
        : <div hidden={!shown} key={key} style={shown ? undefined : {display:"none"}}>{row}</div>;
    }) : view.rows.map((item, offset) => <Fragment key={recordKey(item,view.start+offset) + ":" + (view.start+offset)}>{render(item, view.start + offset)}</Fragment>)}
  </>;
}
