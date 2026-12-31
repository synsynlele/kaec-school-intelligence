import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { RecordPages, recordPageBounds } from "@/components/shared/record-pages";

const rows = Array.from({length:53}, (_,index) => ({id:String(index+1), name:"Unique record " + (index+1)}));
assert.deepEqual(recordPageBounds(53,1,20), {page:1,start:0,end:20});
assert.deepEqual(recordPageBounds(53,9,20), {page:3,start:40,end:53});
assert.deepEqual(recordPageBounds(53,0,10), {page:1,start:0,end:10});
assert.deepEqual(recordPageBounds(0,9,50), {page:1,start:0,end:0});
for (const size of [10,20,50] as const) {
 const result = [];
 for(let page=1; page<=Math.ceil(rows.length/size);page++){
   const {start,end}=recordPageBounds(rows.length,page,size);
   result.push(...rows.slice(start,end));
 }
 assert.deepEqual(result,rows,"Each record occurs exactly once in a complete traversal");
}
const all = renderToStaticMarkup(<RecordPages items={rows} render={item=><p>{item.name}</p>}/>);
assert.equal((all.match(/<p>Unique record /g)??[]).length,20);
assert(all.includes("Showing") && all.includes("Previous") && all.includes("Next"));
for(const option of [10,20,50]) assert(all.includes(`value="${option}"`));
const filtered=rows.filter(row=>Number(row.id)%2===0).reverse();
const result=renderToStaticMarkup(<RecordPages items={filtered} render={item=><p>{item.name}</p>}/>);
assert(result.includes("<p>Unique record 52</p>"));
assert(!result.includes("<p>Unique record 53</p>"));
const table=renderToStaticMarkup(<table><tbody><RecordPages items={rows} tableColumns={1} keepMounted render={item=><tr key={item.id}><td><input defaultValue={item.name}/></td></tr>}/></tbody></table>);
assert.equal((table.match(/hidden="" style="display:none"/g)??[]).length,33,"Offscreen editable rows remain mounted but hidden");
assert(table.includes('colSpan="1"'));
const small=renderToStaticMarkup(<RecordPages items={rows.slice(0,5)} render={item=><p>{item.name}</p>}/>);
assert(!small.includes("Records per page"),"Short lists remain uncluttered");
console.log("Record pagination bounds, full traversal, filter/order-before-page, 10/20/50 controls, semantic table rows and hidden-draft safety passed.");

const review=readFileSync("components/curriculum/scheme-review-client.tsx","utf8");
assert(review.includes("target_limit: activeLimit"),"Use existing server pagination on curriculum review");
assert(review.includes("target_offset: activeOffset"));
assert(!review.includes("items={entries}"),"Do not nest local paging over page-scoped bulk selection");
assert(review.includes("Changing page or page size clears the selection"));
assert(review.includes("selectableEntries.forEach((entry) => next.add(entry.id))"));
assert(review.includes("disabled={pageLoading || promoted"),"No selection on a stale in-flight server page");
const sync=readFileSync("components/workspace/family-sync.tsx","utf8");
assert(sync.includes("Select all loaded parents") && sync.includes("rows.map(r=>r.id)"));
assert(sync.includes("Next source page"),"Distinguish local controls from manual source selection");
for(const file of ["components/hqls/hqls-lesson-reader.tsx","components/hqls/hqls-result-client.tsx","components/assessment/assessment-result-client.tsx","components/student/learning-timetable.tsx"]){
 assert(!readFileSync(file,"utf8").includes("RecordPages"),"Complete print/document/assessment content remains intact: "+file);
}
console.log("Curriculum server page-scoped bulk selection, family source pages, and complete print/assessment exclusions passed.");
