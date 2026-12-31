"use client";

import { RecordPages } from "@/components/shared/record-pages";

import { familyLoginCoverage } from "@/lib/learning/setup-readiness";

import { KsiFeatureIcon } from "@/components/shared/ksi-feature-icon";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { LoginRegister } from "@/components/workspace/login-register";
import { FamilyDirectory, type DirectoryParent, type DirectoryLink } from "@/components/workspace/family-directory";
import { groupAccessLearners, LearnerAccessFilters } from "@/components/workspace/learner-access-filters";
import { getBrowserSupabaseClient } from "@/lib/supabase/client";
import { resolveKsiRuntimeAccess } from "@/lib/supabase/runtime-access";

import { parentLoginDomain, schoolLoginUsername } from "@/lib/learning/school-login";

type Learner = { id: string; name: string; class_name: string | null; has_photo: boolean };
type Parent = { id: string; name: string; username: string; status: string; learners: string[]; learner_ids?: string[] };
type Setup = { learners: Learner[]; parents: Parent[] };

async function passportJpeg(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8_000_000) {
    throw new Error("Use a JPEG, PNG or WebP photo under 8 MB.");
  }
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 400;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("The photo could not be prepared.");
    const scale = Math.max(320 / image.width, 400 / image.height);
    const width = image.width * scale;
    const height = image.height * scale;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, 320, 400);
    context.drawImage(image, (320 - width) / 2, (400 - height) / 2, width, height);
    return canvas.toDataURL("image/jpeg", 0.82).split(",")[1];
  } finally {
    image.close();
  }
}

export function FamilyAccessManager() {
  const [parentSearch, setParentSearch] = useState("");
  const [search, setSearch] = useState("");
  const [classFilter, setClassFilter] = useState("");
  const [schoolId, setSchoolId] = useState("");
  const [setup, setSetup] = useState<Setup | null>(null);
  const [editingParent, setEditingParent] = useState<string | null>(null);
  const [directoryParent, setDirectoryParent] = useState<DirectoryParent | null>(null);
  const [directoryRevision, setDirectoryRevision] = useState(0);
  const [directoryRows, setDirectoryRows] = useState<DirectoryParent[] | null>(null);
  const [directoryUnavailable, setDirectoryUnavailable] = useState(false);
  const [replaceRevoked, setReplaceRevoked] = useState(false);
  const credentialsRef = useRef<HTMLElement | null>(null);
  const parentFormRef = useRef<HTMLFormElement | null>(null);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [photoClass, setPhotoClass] = useState("");
  const [learnerId, setLearnerId] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [credentials, setCredentials] = useState<{ username: string; temporaryPassword: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async (id: string) => {
    const { data, error } = await getBrowserSupabaseClient().rpc("get_learning_family_setup", { school_id: id });
    if (error) throw new Error(error.message);
    setSetup(data as unknown as Setup);
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const access = await resolveKsiRuntimeAccess(getBrowserSupabaseClient());
        const id = access?.activeSchool?.workspace_id;
        if (!id) throw new Error("Choose an active school first.");
        await load(id);
        setSchoolId(id);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Family access is unavailable.");
      }
    })();
  }, [load]);

  useEffect(() => {
    if (credentials) credentialsRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [credentials]);

  useEffect(() => {
    if (directoryParent || editingParent) parentFormRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [directoryParent, editingParent]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setDirectoryRows(null);
      setDirectoryUnavailable(false);
      try { await load(schoolId); } finally {setDirectoryRevision(old => old + 1);}
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The action could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  function resetParentPassword(parent: Parent) {
    if (!window.confirm(`Replace the password for ${parent.name}?`)) return;
    void run(async () => {
      const { data: { session } } = await getBrowserSupabaseClient().auth.getSession();
      if (!session) throw new Error("Sign in again to reset a password.");
      const response = await fetch("/api/learning/parent-account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "reset", schoolId, accountId: parent.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not reset the parent password.");
      setCredentials(result);
      setMessage(result.registerSaved===false?"Password reset. The register could not retain it; copy the temporary password now.":"Parent password reset. Copy the new login details above.");
    });
  }

  function resetParentForm() {
    setEditingParent(null);
    setDirectoryParent(null);
    setReplaceRevoked(false);
    setName("");
    setHandle("");
    setSelected([]);
    setSearch("");
    setClassFilter("");
  }

  function saveParent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      if (editingParent) {
        const { error } = await getBrowserSupabaseClient().rpc("update_learning_parent", {
          school_id: schoolId, account_id: editingParent, parent_name: name, learner_ids: selected,
        });
        if (error) throw new Error(error.message);
        resetParentForm();
        setMessage("Parent details and learner links updated.");
        return;
      }
      if (!directoryParent) throw new Error("Choose a registered parent from the directory first.");
      const { data: { session } } = await getBrowserSupabaseClient().auth.getSession();
      if (!session) throw new Error("Sign in again to issue an account.");
      const response = await fetch("/api/learning/parent-account", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ action: "issue", schoolId, parentName: name, handle: handle.trim().toLowerCase(), learnerIds: selected, directoryId: directoryParent.id, ...(replaceRevoked ? { replaceRevoked: true } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setCredentials(result);
      resetParentForm();
      setMessage(result.registerSaved===false?"Login issued. The register could not retain it; copy the temporary password now.":"Portal login issued. Share the new credentials privately.");
    });
  }

  async function issueNewParent(parent: {id:string;name:string;email:string;phone:string;alternatePhone:string;preferredChannel:string;active:boolean;links:DirectoryLink[]}, username:string) {
    if (credentials) throw new Error("Copy and hide the previous credentials first.");
    setBusy(true); setError(""); setMessage("");
    try {
      const { data: { session } } = await getBrowserSupabaseClient().auth.getSession();
      if (!session) throw new Error("Sign in again to issue an account.");
      const response = await fetch("/api/learning/parent-account", {
        method:"POST", headers:{"Content-Type":"application/json",Authorization:`Bearer ${session.access_token}`},
        body:JSON.stringify({action:"issue",schoolId,parentName:parent.name,handle:username,learnerIds:parent.links.map(link=>link.learnerId),newDirectory:parent}),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not register the parent.");
      setCredentials(result); resetParentForm(); setMessage(result.registerSaved===false?"Parent registered. The register could not retain the password; copy it now.":"Parent registered and portal login issued. Share the credentials privately.");
      setDirectoryRows(null);
      try { await load(schoolId); } catch { setError("Login created. Copy the credentials, then refresh the parent directory."); }
      finally {setDirectoryRevision(old=>old+1);}
    } finally {setBusy(false);}
  }

  function updatePhoto(remove: boolean) {
    void run(async () => {
      const jpeg = remove ? null : photo && await passportJpeg(photo);
      if (!remove && !jpeg) throw new Error("Choose a passport photo.");
      const { error } = await getBrowserSupabaseClient().rpc("save_learning_passport_photo", {
        school_id: schoolId, target_learner: learnerId, photo_jpeg: jpeg,
      });
      if (error) throw new Error(error.message);
      setPhoto(null);
      setMessage(remove ? "Passport photo removed." : "Passport photo saved.");
    });
  }

  if (!setup) return <p role={error ? "alert" : "status"}>{error || "Loading family access…"}</p>;

  const groups = groupAccessLearners(setup.learners, (learner) => learner.class_name || "No class assigned");
  const photoLearners = groups.find(([name]) => name === photoClass)?.[1] ?? [];
  const photoLearner = photoLearners.find(({ id }) => id === learnerId);
  const query = search.trim().toLowerCase();
  const previouslyPermitted = new Set(setup.parents.find(parent => parent.id === editingParent)?.learner_ids ?? []);
  const visibleGroups = groups.filter(([name]) => !classFilter || classFilter === name)
    .map(([name, learners]) => [name, learners.filter((learner) => learner.name.toLowerCase().includes(query) && (!directoryParent || directoryParent.links.some(link => link.learnerId === learner.id) || previouslyPermitted.has(learner.id)))] as const)
    .filter(([, learners]) => learners.length);

  const parentQuery = parentSearch.trim().toLowerCase();
  const familyCoverage = familyLoginCoverage(setup.learners.map(learner => learner.id), setup.parents);
  const activeLearnerNames = new Map(setup.learners.map(learner => [learner.id, learner.name]));
  const portalAccounts = setup.parents.map(parent => ({
    ...parent,
    learners: parent.learner_ids?.flatMap(id => {
      const label = activeLearnerNames.get(id);
      return label ? [label] : [];
    }) ?? parent.learners,
  }));
  const unlinkedAccounts = directoryRows === null
    ? directoryUnavailable ? portalAccounts.filter(parent=>parent.status!=="Revoked") : []
    : portalAccounts.filter(parent => parent.status !== "Revoked" && !directoryRows.some(record => record.accountId === parent.id));
  const visibleParents = unlinkedAccounts.filter((parent) =>
    [parent.name, schoolLoginUsername(parent.username, parentLoginDomain), ...parent.learners].some((value) => value.toLowerCase().includes(parentQuery))
  );

  function beginIssue(parent: DirectoryParent, replacing = false) {
    resetParentForm();
    setDirectoryParent(parent);
    setName(parent.name);
    setSelected(parent.links.filter(link => setup?.learners.some(l => l.id === link.learnerId)).map(link => link.learnerId));
    setReplaceRevoked(replacing);
  }

  function beginEditAccess(account: Parent, parent?: DirectoryParent) {
    resetParentForm();
    setEditingParent(account.id);
    setDirectoryParent(parent ?? null);
    setName(parent?.name ?? account.name);
    setSelected(account.learner_ids ?? []);
  }

  function revokeParent(parent: Parent) {
    if (!window.confirm(`Revoke portal access for ${parent.name}? The contact record will remain.`)) return;
    void run(async () => {
      const { error } = await getBrowserSupabaseClient().rpc("revoke_learning_parent", { school_id: schoolId, account_id: parent.id });
      if (error) throw new Error(error.message);
      if (editingParent === parent.id) resetParentForm();
      setMessage("Parent portal access revoked. Contact details were preserved.");
    });
  }

  const parentForm = (
        <form ref={parentFormRef} onSubmit={saveParent} className="scroll-mt-4 mt-3 space-y-3 rounded-lg border border-zinc-200 bg-white p-3" aria-label={editingParent ? "Edit portal permissions" : "Issue parent portal login"}>
          <h4 className="font-bold">{editingParent ? "Edit portal permissions" : replaceRevoked ? "Issue replacement login" : "Issue portal login"}</h4>
          <p className="text-sm text-zinc-600">{replaceRevoked ? "The old login stays revoked. Choose a new username and confirm the learners." : "Only the learners selected here will be visible in the parent portal. Contact relationships are separate."}</p>
          <label className="block">Parent or guardian name
            <input required maxLength={120} value={name} readOnly={Boolean(directoryParent)} onChange={(e) => setName(e.target.value)} className="block w-full rounded border p-2" />
          </label>
          {!editingParent && <div className="space-y-2">
            <label className="block font-semibold">Username
              <input required type="email" maxLength={58} value={handle} autoComplete="off"
                onChange={(e) => setHandle(e.target.value)} placeholder="parentname@kaec.com" className="block w-full rounded border p-2 font-normal" />
            </label>
            <p className="text-sm text-zinc-600">Enter your school-issued username. This can be your own email-shaped username, not the parent&apos;s personal email.</p>
            <div className="rounded-lg bg-emerald-50 p-3 text-sm"><strong>Temporary password</strong><p>KSI generates a secure password when you issue the login. The username and password will appear together for you to copy privately.</p></div>
          </div>}
          <fieldset className="space-y-1">
            <legend className="font-semibold">Learners verified by the school</legend>
            <LearnerAccessFilters search={search} className={classFilter} classes={groups.map(([name]) => name)}
              onSearch={setSearch} onClass={setClassFilter} />
            <p className="text-sm text-zinc-600">{selected.length} selected</p>
            {directoryParent && editingParent && setup.parents.find(parent=>parent.id===editingParent)?.learner_ids?.some(id=>!directoryParent.links.some(link=>link.learnerId===id)) && <p className="text-sm text-amber-800">Some current portal permissions are not in the contact links. Review them explicitly; they are not removed automatically.</p>}
            {visibleGroups.length === 0 && <p className="py-2 text-sm text-zinc-600">No learners match these filters.</p>}
            <div className="max-h-64 overflow-auto">{visibleGroups.map(([name, learners]) => <section key={name}>
              <h3 className="bg-stone-100 px-2 py-1 text-sm font-semibold">{name}</h3>
              {<RecordPages items={learners} resetKey={JSON.stringify([search,classFilter])}  render={(learner) => (
              <label key={learner.id} className="flex items-center gap-2 p-1">
                <input type="checkbox" checked={selected.includes(learner.id)} onChange={(event) => {
                  const checked = event.target.checked;
                  setSelected((previous) => checked ? [...previous, learner.id] : previous.filter((id) => id !== learner.id));
                }} />
                {learner.name} {learner.class_name && `· ${learner.class_name}`}
              </label>
            )} />}</section>)}</div>
          </fieldset>
          <button type="submit" disabled={busy || selected.length === 0 || selected.length > 30 || (!editingParent && Boolean(credentials))}
            className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-50">{editingParent ? "Save portal access" : replaceRevoked ? "Issue replacement login" : "Issue login"}</button>
          {(editingParent || directoryParent) && <button type="button" disabled={busy} onClick={resetParentForm} className="ml-3 py-2 font-semibold underline">Cancel</button>}
        </form>
  );

  function renderAccountActions(account: Parent, directory?: DirectoryParent) {
    return <>
      <p className="break-all"><strong>Username:</strong> {schoolLoginUsername(account.username, parentLoginDomain)}</p>
      <p><strong>Portal status:</strong> {account.status}</p>
      <p className="break-words"><strong>Permitted learners:</strong> {account.learners.join(", ") || "None"}</p>
      {account.status !== "Revoked" && <>
        {directory && !directory.active && <p className="text-amber-800">Archived contact. Portal access remains until explicitly revoked.</p>}
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {account.learner_ids && <button type="button" disabled={busy} className="min-h-11 font-semibold text-emerald-900 underline" onClick={()=>beginEditAccess(account,directory)}>Edit portal access</button>}
          <button type="button" disabled={busy||Boolean(credentials)} className="min-h-11 font-semibold text-emerald-900 underline" onClick={()=>resetParentPassword(account)}>Reset school password</button>
          <button type="button" disabled={busy} className="min-h-11 font-semibold text-red-800 underline" onClick={()=>revokeParent(account)}>Revoke portal access</button>
        </div>
        {editingParent===account.id && parentForm}
      </>}
    </>;
  }

  function renderDirectoryPortal(parent: DirectoryParent, account: Parent | undefined) {
    const canIssue = directoryRows !== null && parent.active && parent.links.some(link=>setup?.learners.some(l=>l.id===link.learnerId));
    const issuingHere = !editingParent && directoryParent?.id === parent.id;
    if (account && account.status !== "Revoked") return renderAccountActions(account,parent);
    if (parent.accountId && !account) return <p role="status">Portal status unavailable. Refresh before issuing a login.</p>;
    return <>
      <p>{account?.status === "Revoked" ? "Previous portal login revoked. No portal access." : "No portal login yet. This parent is registered as a contact only."}</p>
      {canIssue ? <>
        {!issuingHere && <button type="button" disabled={busy||Boolean(credentials)} className="min-h-11 font-semibold text-emerald-900 underline" onClick={()=>beginIssue(parent,account?.status==="Revoked")}>{account?.status==="Revoked"?"Issue replacement login":"Issue portal login"}</button>}
        {issuingHere && parentForm}
      </>:<p className="text-zinc-600">{directoryRows===null?"Refreshing family records.":parent.active?"Link an active learner in the contact record first.":"Restore the contact record first if portal access is needed."}</p>}
    </>;
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">{error}</p>}
      {message && <p role="status">{message}</p>}
      <section className="rounded-xl border border-zinc-200 bg-white p-4 text-sm">
        <h2 className="font-semibold">Family portal setup</h2>
        <p className="mt-2">{setup.parents.filter(parent => parent.status === "Active").length} activated · {setup.parents.filter(parent => parent.status === "Awaiting activation").length} awaiting activation · {setup.parents.filter(parent => parent.status === "Expired").length} expired.</p>
        <p className="mt-2">{familyCoverage === null ? "Learner link coverage is unavailable." : `${familyCoverage} of ${setup.learners.length} active learners have a linked activated parent account.`} Review family records and issue or reset access only for confirmed contacts.</p>
      </section>
      {credentials && (
        <section ref={credentialsRef} className="scroll-mt-4 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <h2 className="font-semibold"><KsiFeatureIcon feature="security" size="md" />Share these details privately</h2>
          <p className="break-all">Username <strong>{credentials.username}</strong></p>
          <p className="break-all">Temporary password <strong>{credentials.temporaryPassword}</strong></p>
          <p className="text-sm">The temporary password expires in seven days and must be changed before viewing results.</p>
          <button type="button" className="mr-3 rounded-lg border border-emerald-700 px-3 py-2 text-sm font-semibold"
            onClick={() => void navigator.clipboard.writeText(
              `Username: ${credentials.username}\nTemporary password: ${credentials.temporaryPassword}`
            ).catch(() => setError("Could not copy the credentials. Select and copy them manually."))}>
            Copy login details
          </button>
          <button type="button" onClick={() => setCredentials(null)} className="font-semibold underline">Hide credentials</button>
        </section>
      )}
      <details className="space-y-3 rounded-xl border border-stone-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold text-emerald-900">Learner passport photo</summary>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block min-w-0">Class
            <select value={photoClass} disabled={busy} onChange={(e) => {
              setPhotoClass(e.target.value);
              setLearnerId("");
              setPhoto(null);
            }} className="block w-full min-w-0 rounded border p-2">
              <option value="">Choose class</option>
              {groups.map(([name]) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
          <label className="block min-w-0">Learner
            <select value={photoLearner?.id ?? ""} disabled={busy || !photoLearners.length}
              onChange={(e) => { setLearnerId(e.target.value); setPhoto(null); }}
              className="block w-full min-w-0 rounded border p-2">
              <option value="">{photoClass ? "Choose learner" : "Choose class first"}</option>
              {photoLearners.map((learner) => <option key={learner.id} value={learner.id}>
                {learner.name}{learner.has_photo ? " · Photo saved" : ""}
              </option>)}
            </select>
          </label>
        </div>
        <label className="block">Photo file
          <input key={photoLearner?.id ?? ""} type="file" accept="image/jpeg,image/png,image/webp"
            disabled={busy || !photoLearner}
            onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="block w-full" />
        </label>
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={busy || !photoLearner || !photo} onClick={() => updatePhoto(false)}
            className="rounded-lg bg-emerald-900 px-4 py-2 font-semibold text-white disabled:opacity-50">Save photo</button>
          {photoLearner?.has_photo && (
            <button type="button" disabled={busy} onClick={() => updatePhoto(true)} className="font-semibold text-red-800 underline">Remove photo</button>
          )}
        </div>
      </details>

      <LoginRegister key={schoolId} kind="parent" schoolId={schoolId}
        rows={[
          ...portalAccounts.filter(parent=>parent.status!=="Revoked").map(parent=>({id:parent.id,name:parent.name,detail:parent.learners.join(", "),username:schoolLoginUsername(parent.username,parentLoginDomain),status:parent.status,canReset:true})),
          ...(directoryRows??[]).filter(parent=>parent.active&&(!parent.accountId||portalAccounts.some(account=>account.id===parent.accountId&&account.status==="Revoked"))).map(parent=>({id:parent.id,name:parent.name,detail:parent.links.flatMap(link=>activeLearnerNames.has(link.learnerId)?[activeLearnerNames.get(link.learnerId)!]:[]).join(", "),username:null,status:"No active portal login",canReset:false})),
        ]}
        disabled={busy||Boolean(credentials)}/>
      <FamilyDirectory schoolId={schoolId} learners={setup.learners} revision={directoryRevision} accounts={portalAccounts}
        onDirectoryLoaded={setDirectoryRows}
        onDirectoryUnavailable={setDirectoryUnavailable}
        onChanged={() => { resetParentForm(); void load(schoolId).catch(cause => setError(cause instanceof Error ? cause.message : "Could not refresh parent accounts.")); }}
        onNewLogin={issueNewParent} credentialsVisible={Boolean(credentials)} renderPortalAccess={renderDirectoryPortal} />

      {unlinkedAccounts.length>0 && <details className="space-y-3 rounded-xl border border-amber-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold text-amber-900">{directoryUnavailable && directoryRows===null?"Portal accounts (directory temporarily unavailable)":"Older portal accounts without a directory link"} ({unlinkedAccounts.length})</summary>
        <p className="text-sm text-zinc-600">These existing accounts remain usable. No parent identities have been matched or merged automatically.</p>
        <label className="block text-sm font-semibold">Search older logins
          <input type="search" value={parentSearch} onChange={event=>setParentSearch(event.target.value)} placeholder="Name, username or learner" className="mt-2 block min-h-11 w-full rounded-xl border border-zinc-300 px-3 py-2" />
        </label>
        {<RecordPages items={visibleParents} resetKey={parentSearch}  render={parent=><details key={parent.id} className="rounded-lg border border-zinc-200 p-3"><summary className="cursor-pointer font-bold">{parent.name} · {parent.status}</summary><div className="mt-2 space-y-2 text-sm">{renderAccountActions(parent)}</div></details>} />}
      </details>}

    </div>
  );
}
