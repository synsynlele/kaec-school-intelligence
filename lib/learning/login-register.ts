export type LoginRegisterRow = {id:string;name:string;detail:string;username:string|null;status:string;canReset:boolean};
export type NewTemporaryLogin = {id:string;name:string;detail:string;status:string;username:string;password:string};
// Escape untrusted spreadsheet strings; credentials themselves use text, not a spreadsheet.
const csvCell=(value:string)=>'"'+(/^[\s]*[=+\-@\t\r]/.test(value)?"'":"")+value.replaceAll('"','""')+'"';
export function loginRegisterCsv(rows:LoginRegisterRow[]) {
 return [["Name","Class / linked learners","School username","Status"],...rows.map(row=>[row.name,row.detail,row.username??"",row.status])].map(row=>row.map(csvCell).join(",")).join("\r\n");
}
export function temporaryLoginText(rows:NewTemporaryLogin[]) {
 const line=(value:string)=>value.replace(/[\r\n\t]+/g," ");
 return "PRIVATE SCHOOL LOGIN DETAILS\nShare each login only with its intended recipient. Delete this file after distribution. Temporary passwords must be changed on first use.\n\n"+rows.map(row=>"Name: "+line(row.name)+"\nClass / linked learners: "+line(row.detail)+"\nUsername: "+line(row.username)+"\nStatus: "+line(row.status)+"\nTemporary password: "+(row.password?line(row.password):"Not available")+"\n").join("\n");
}
