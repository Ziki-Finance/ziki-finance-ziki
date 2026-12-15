"use client";

import { useActionState, useState } from "react";
import { recordSecurityVerification } from "@/app/actions/security-verification";
import { AttachmentPicker } from "@/components/attachment-picker";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

export function SecurityVerificationForm({ findingId }: { findingId: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [state, action, pending] = useActionState(recordSecurityVerification.bind(null, findingId), {});
  return (
    <form
      action={(data: FormData) => {
        for (const file of files) data.append("file", file);
        action(data);
      }}
      className="mt-4 space-y-3"
    >
      <Select
        label="Outcome"
        labelClassName="-mb-1 text-sm font-medium text-zk-text"
        name="outcome"
        required
        placeholder="Choose an outcome"
        options={[
          { value: "pass", label: "Fix verified" },
          { value: "fail", label: "Verification failed" },
          { value: "reopen", label: "Verification failed and reopen the issue" },
        ]}
      />
      <div>
        <label htmlFor="verification-notes" className="text-sm font-medium text-zk-text">What did you verify?</label>
        <Textarea id="verification-notes" name="notes" required maxLength={4000} rows={4} />
      </div>
      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-zk-text">Verification evidence</legend>
        <p className="text-sm text-zk-text2">Optional. Attach one file. Evidence follows the finding’s visibility.</p>
        <AttachmentPicker files={files} onChange={setFiles} disabled={pending} />
        {files.length > 1 ? <p role="alert" className="text-sm text-zk-bad-fg">Keep one evidence file.</p> : null}
      </fieldset>
      {state.error ? <p role="alert" className="text-sm text-zk-bad-fg">{state.error}</p> : null}
      {state.ok ? <p role="status" className="text-sm text-zk-text2">Verification recorded.</p> : null}
      <Button type="submit" disabled={pending || files.length > 1}>{pending ? "Recording…" : "Record verification"}</Button>
    </form>
  );
}
