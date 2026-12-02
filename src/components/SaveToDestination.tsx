/**
 * Step 3: the save step. No real save destination is connected yet (Google Drive is not connected for
 * file saves, and a paired device cannot receive files), so this step says that honestly instead of
 * offering a pretend destination. The approval flow (exact plan, hash, read-back verify) is built and
 * tested on the server; it activates the day a real destination is wired in.
 */
export function SaveToDestination({ name }: { name: string; base64: string }) {
  return (
    <div className="border border-[rgba(var(--primary-rgb),0.3)] rounded-lg p-2.5 flex flex-col gap-2" aria-label="Save to destination">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-orbitron text-[10px] tracking-widest text-[var(--primary)]">SAVE TO . . .</span>
        <span className="font-mono-tech text-[10px] text-[var(--warn)]">NO DESTINATION CONNECTED YET</span>
      </div>
      <p className="font-mono-tech text-[11px] text-[var(--text-dim)]">
        {name} stays here in the studio: nothing was saved anywhere and no pretend copy was made.
        To save files, connect Google Drive in SETTINGS &gt; PROVIDERS. Saving will then show the exact
        plan (destination, folder, final name) and wait for your approval before anything is written.
      </p>
    </div>
  );
}
