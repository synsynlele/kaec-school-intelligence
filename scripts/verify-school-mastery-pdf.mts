import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLearningTermPdf } from "../lib/pdf/diagnosis-pdf";
import { masteryPolicySummary, readSchoolMasteryPolicy } from "../lib/learning/mastery-policy";
import type { TermReport } from "../lib/learning/result-report";

const base: TermReport = {
  id: "synthetic-report", learner_id: "synthetic-learner", learner_name: "Synthetic learner",
  school_name: "Synthetic campus", school_logo: null, class_name: "JSS1",
  academic_session: "2026/2027", term: "First Term", kind: "term",
  published_at: "2026-12-20T00:00:00Z", mastery_progressing_at: 60, assessments: [],
};
const subject = (name: string, score: number) => ({
  id: name, title: name, subject: name,
  maxima: { objective:100, subjective:0, critical_thinking:0, project:0 },
  scores: { objective:score, subjective:0, critical_thinking:0, project:0 },
});
const legacy = {...base, assessments:[subject("Legacy 50",50),subject("Legacy 60",60)]};
const legacyBytes = createLearningTermPdf([legacy]);
const kns = {...base, term:"Second Term", mastery_progressing_at:50, assessments:[
  subject("Boundary49",49),subject("Boundary50",50),subject("Boundary99",99),subject("Boundary100",100),
  subject("FractionBelow50",49.999),subject("FractionBelow100",99.999),
]};
const custom = {...base, term:"Second Term", school_name:"Other campus", mastery_progressing_at:70,
  assessments:[subject("Custom69",69),subject("Custom70",70)]};
const knsBytes=createLearningTermPdf([kns]), customBytes=createLearningTermPdf([custom]);
assert.deepEqual(createLearningTermPdf([legacy]),legacyBytes,"Prior report bytes do not change when another school publishes a different policy");
assert.equal(masteryPolicySummary(50),"Incomplete below 50% · Progressing 50% to below 100% · Complete exactly 100%");
assert.equal(readSchoolMasteryPolicy({school_id:"school",school_name:"Synthetic",configured:true,progressing_at:50,revision:1,preset:"kns",can_configure:true},"school").progressing_at,50);
assert.throws(()=>readSchoolMasteryPolicy({school_id:"other",school_name:"Synthetic",configured:true,progressing_at:50,revision:1,preset:"kns",can_configure:true},"school"),/verified/);
const dir=mkdtempSync(join(tmpdir(),"ksi-mastery-pdf-"));
try {
  let hasPdftotext=false;
  try { execFileSync("pdftotext",["-v"],{stdio:"ignore"}); hasPdftotext=true; } catch {}
  if(hasPdftotext){
    const extract = (name: string, bytes: Uint8Array) => {
      const path=join(dir,name+".pdf");writeFileSync(path,bytes);
      return execFileSync("pdftotext",["-layout",path,"-"],{encoding:"utf8"});
    };
    const old=extract("old",legacyBytes), a=extract("kns",knsBytes), b=extract("custom",customBytes);
    const expect=(text:string,name:string,grade:string)=>assert.ok(text.split("\n").some((line,index,lines)=>line.includes(name)&&(line.includes(grade)||lines[index+1]?.includes(grade))),`Expected ${name} ${grade}\n${text}`);
    expect(old,"Legacy 50","Incomplete");expect(old,"Legacy 60","Progressing");
    expect(a,"Boundary49","Incomplete");expect(a,"Boundary50","Progressing");expect(a,"Boundary99","Progressing");expect(a,"Boundary100","Complete");
    expect(a,"FractionBelow50","Incomplete");expect(a,"FractionBelow100","Progressing");
    expect(b,"Custom69","Incomplete");expect(b,"Custom70","Progressing");
    assert.match(old,/Progressing\s+60%/);assert.match(a,/Progressing\s+50%/);assert.match(b,/Progressing\s+70%/);
    console.log("School mastery PDF PASS: exact 49/50/99/100 boundaries, fractional comparison, distinct 60/50/70 labels, historic PDF bytes unchanged.");
  } else {
    console.log("School mastery PDF byte/scope checks passed; pdftotext unavailable for text extraction. Run with Poppler to verify rendered labels.");
  }
} finally { rmSync(dir,{force:true,recursive:true}); }
