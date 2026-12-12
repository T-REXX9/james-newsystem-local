import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, BookOpen, ChevronLeft, ChevronRight, CircleCheck, Plus, RefreshCw, Users, X } from "lucide-react";
import type { Contact } from "../../../types";
import SearchableSelect from "../../SearchableSelect";
import { fetchContacts } from "../../../services/customerDatabaseLocalApiService";
import {
  describeDuplicateCustomerSet,
  dismissDuplicateCustomerPair,
  dismissDuplicateCustomerSet,
  fetchDuplicateCustomerSets,
  mergeDuplicateCustomerSet,
  type DuplicateCustomerSet,
  type DuplicateGroupCustomer,
} from "../../../services/duplicateCustomerService";
import { shouldSuppressAuthError } from "../../../services/localApiAuth";
import { useToast } from "../../ToastProvider";

const PAGE_SIZE = 30;

const MATCH_LABELS: Record<string, string> = {
  company_exact: "Same name",
  company_similar: "Similar name",
  phone: "Same phone",
  tin: "Same TIN",
  contact_person: "Same contact person",
  address: "Same address",
};

/** What happens to one customer in a group. */
type Role = "keep" | "merge" | "separate";

const ROLE_LABELS: Array<[Role, string]> = [
  ["keep", "Keep"],
  ["merge", "Merge into kept"],
  ["separate", "Leave separate"],
];

const PAGE_TUTORIAL_STEPS = [
  {
    title: "Groups of the same customer",
    body: "Each box is a group of customers that look like the same customer saved more than once. A group can have 2, 3 or more customers.",
    target: "[data-tutorial='group-list']",
  },
  {
    title: "Check who stays",
    body: "“Keep” is the customer that stays. The ones set to “Merge into kept” move into it with all their sales, invoices and payments. If one is a different business, set it to “Leave separate”.",
    target: "[data-tutorial='group-roles']",
  },
  {
    title: "Tick the groups to merge",
    body: "Tick the box of every group you checked. Use “Select all shown” to tick every group on the screen. Click “Not duplicates” on a group that is all different businesses.",
    target: "[data-tutorial='group-select']",
  },
  {
    title: "Merge them all at once",
    body: "Click “Merge selected”, read the summary, tick the confirmation and click “Merge now”. Nothing is merged until you do.",
    target: "[data-tutorial='merge-selected']",
  },
];

type SpotlightBounds = { top: number; left: number; width: number; height: number };

const setKey = (ids: string[]): string => [...ids].sort().join("|");

const defaultRoles = (group: DuplicateCustomerSet): Record<string, Role> =>
  Object.fromEntries(group.customers.map((c) => [c.session_id, c.session_id === group.suggested_keep ? "keep" : "merge"]));

const detailLine = (customer: DuplicateGroupCustomer): string[] =>
  [
    customer.contact_person,
    customer.phone,
    customer.address,
    customer.tin ? `TIN ${customer.tin}` : "",
    customer.sales_person ? `Sales: ${customer.sales_person}` : "",
    customer.price_group ? `Price: ${customer.price_group}` : "",
    customer.registered && !customer.registered.startsWith("0000") ? `Since ${customer.registered}` : "",
  ].filter(Boolean);

export default function DuplicateCustomersView() {
  const { addToast } = useToast();
  const [groups, setGroups] = useState<DuplicateCustomerSet[]>([]);
  const [roles, setRoles] = useState<Record<string, Record<string, Role>>>({});
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [failures, setFailures] = useState<Record<string, string[]>>({});
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [filterId, setFilterId] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [busyKey, setBusyKey] = useState("");

  const [showManual, setShowManual] = useState(false);
  const [contacts, setContacts] = useState<Contact[] | null>(null);
  const [manualIds, setManualIds] = useState<string[]>([]);
  const [manualError, setManualError] = useState("");

  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<{ merged: number; customers: number; failed: number } | null>(null);

  const [showTutorial, setShowTutorial] = useState(false);
  const [tutorialStep, setTutorialStep] = useState(0);
  const [spotlightBounds, setSpotlightBounds] = useState<SpotlightBounds | null>(null);
  const tutorialTargetSelector = PAGE_TUTORIAL_STEPS[tutorialStep]?.target;

  const running = progress !== null && summary === null;

  const loadGroups = useCallback(async () => {
    setLoading(true);
    setListError("");
    try {
      const list = await fetchDuplicateCustomerSets();
      setGroups(list);
      setRoles(Object.fromEntries(list.map((group) => [setKey(group.session_ids), defaultRoles(group)])));
      setSelected(new Set());
      setFailures({});
    } catch (err) {
      if (!shouldSuppressAuthError(err)) setListError(err instanceof Error ? err.message : "Unable to load possible duplicates.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  // The full customer list is only needed for building a group by hand.
  useEffect(() => {
    if (!showManual || contacts !== null) return;
    let active = true;
    fetchContacts({ lightweight: true, throwOnError: true })
      .then((list) => active && setContacts(list))
      .catch((err) => {
        if (active && !shouldSuppressAuthError(err)) setManualError(err instanceof Error ? err.message : "Unable to load customers.");
      });
    return () => {
      active = false;
    };
  }, [showManual, contacts]);

  useEffect(() => {
    if (!showTutorial) {
      setSpotlightBounds(null);
      return;
    }
    let frame = 0;
    const selector = tutorialTargetSelector;
    const updateSpotlight = () => {
      const target = selector ? document.querySelector<HTMLElement>(selector) : null;
      if (!target) {
        setSpotlightBounds(null);
        return;
      }
      const rect = target.getBoundingClientRect();
      setSpotlightBounds((previous) => {
        const next = { top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12 };
        if (
          previous &&
          Math.abs(previous.top - next.top) < 1 &&
          Math.abs(previous.left - next.left) < 1 &&
          Math.abs(previous.width - next.width) < 1 &&
          Math.abs(previous.height - next.height) < 1
        ) return previous;
        return next;
      });
    };
    const target = selector ? document.querySelector<HTMLElement>(selector) : null;
    target?.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    frame = window.requestAnimationFrame(updateSpotlight);
    const observer = new MutationObserver(updateSpotlight);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    window.addEventListener("resize", updateSpotlight);
    window.addEventListener("scroll", updateSpotlight, true);
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", updateSpotlight);
      window.removeEventListener("scroll", updateSpotlight, true);
    };
  }, [showTutorial, tutorialStep, tutorialTargetSelector]);

  const filterOptions = useMemo(() => {
    const seen = new Map<string, { value: string; label: string; keywords: string[] }>();
    for (const group of groups) {
      for (const customer of group.customers) {
        seen.set(customer.session_id, {
          value: customer.session_id,
          label: `${customer.company || "Unnamed customer"}${customer.phone ? ` · ${customer.phone}` : ""}`,
          keywords: [customer.contact_person, customer.phone, customer.address].filter(Boolean),
        });
      }
    }
    return [...seen.values()];
  }, [groups]);

  const manualOptions = useMemo(
    () =>
      (contacts ?? [])
        .filter((contact) => String(contact.id || "").trim() && !manualIds.includes(String(contact.id)))
        .map((contact) => ({
          value: String(contact.id),
          label: `${contact.company || "Unnamed customer"}${contact.mobile || contact.phone ? ` · ${contact.mobile || contact.phone}` : ""}`,
          keywords: [contact.name, contact.mobile, contact.phone, contact.address].filter(Boolean) as string[],
        })),
    [contacts, manualIds],
  );

  const contactName = (id: string): string =>
    contacts?.find((contact) => String(contact.id) === id)?.company || "Customer";

  const filteredGroups = useMemo(() => {
    const matching = filterId ? groups.filter((group) => group.session_ids.includes(filterId)) : [];
    // Once the filtered customer has been merged away, show every group again.
    return matching.length > 0 ? matching : groups;
  }, [groups, filterId]);
  const shownGroups = filteredGroups.slice(0, visibleCount);

  const rolesFor = (group: DuplicateCustomerSet): Record<string, Role> => roles[setKey(group.session_ids)] ?? defaultRoles(group);
  const mergeIdsFor = (group: DuplicateCustomerSet): string[] =>
    group.customers.filter((c) => rolesFor(group)[c.session_id] === "merge").map((c) => c.session_id);
  const keepIdFor = (group: DuplicateCustomerSet): string =>
    group.customers.find((c) => rolesFor(group)[c.session_id] === "keep")?.session_id ?? group.suggested_keep;

  const setRole = (group: DuplicateCustomerSet, id: string, role: Role) => {
    const key = setKey(group.session_ids);
    setRoles((previous) => {
      const current = { ...(previous[key] ?? defaultRoles(group)) };
      if (role === "keep") {
        // Only one customer can stay: the previous one now merges into it.
        for (const [otherId, otherRole] of Object.entries(current)) {
          if (otherRole === "keep") current[otherId] = "merge";
        }
      } else if (current[id] === "keep") {
        // Moving the kept customer away: the next customer that merges becomes the one kept.
        const next = group.customers.find((c) => c.session_id !== id && current[c.session_id] === "merge");
        if (!next) return previous;
        current[next.session_id] = "keep";
      }
      current[id] = role;
      return { ...previous, [key]: current };
    });
  };

  const toggleSelected = (key: string, on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });

  const selectableShown = shownGroups.filter((group) => mergeIdsFor(group).length > 0);
  const allShownSelected = selectableShown.length > 0 && selectableShown.every((group) => selected.has(setKey(group.session_ids)));
  const selectedGroups = groups.filter((group) => selected.has(setKey(group.session_ids)) && mergeIdsFor(group).length > 0);
  const selectedCustomerCount = selectedGroups.reduce((sum, group) => sum + mergeIdsFor(group).length, 0);

  /** Replaces a group with what is left of it; groups with fewer than two customers disappear. */
  const replaceGroup = (oldKey: string, remaining: DuplicateCustomerSet | null) => {
    setGroups((previous) =>
      previous.flatMap((group) => (setKey(group.session_ids) !== oldKey ? [group] : remaining && remaining.customers.length >= 2 ? [remaining] : [])),
    );
    setSelected((previous) => {
      const next = new Set(previous);
      next.delete(oldKey);
      return next;
    });
    if (remaining && remaining.customers.length >= 2) {
      setRoles((previous) => ({ ...previous, [setKey(remaining.session_ids)]: defaultRoles(remaining) }));
    }
  };

  const regroup = (group: DuplicateCustomerSet, keepIds: string[]): DuplicateCustomerSet | null => {
    const customers = group.customers.filter((c) => keepIds.includes(c.session_id));
    if (customers.length < 2) return null;
    const sorted = [...customers].sort((a, b) => b.sales_count - a.sales_count);
    return { ...group, customers: sorted, session_ids: sorted.map((c) => c.session_id), suggested_keep: sorted[0].session_id };
  };

  const dismissGroup = async (group: DuplicateCustomerSet) => {
    const key = setKey(group.session_ids);
    setBusyKey(key);
    try {
      await dismissDuplicateCustomerSet(group.session_ids);
      replaceGroup(key, null);
      addToast({ type: "success", title: "Marked as different customers", description: "This group will not be suggested again.", durationMs: 4000 });
    } catch (err) {
      if (!shouldSuppressAuthError(err)) {
        setFailures((previous) => ({ ...previous, [key]: [err instanceof Error ? err.message : "Unable to save this choice."] }));
      }
    } finally {
      setBusyKey("");
    }
  };

  const runBulkMerge = async () => {
    const queue = [...selectedGroups];
    setProgress({ done: 0, total: queue.length });
    let mergedGroups = 0;
    let mergedCustomers = 0;
    let failedGroups = 0;
    for (const [index, group] of queue.entries()) {
      const key = setKey(group.session_ids);
      const keepId = keepIdFor(group);
      const mergeIds = mergeIdsFor(group);
      const separateIds = group.customers.filter((c) => rolesFor(group)[c.session_id] === "separate").map((c) => c.session_id);
      try {
        const result = await mergeDuplicateCustomerSet(keepId, mergeIds);
        mergedCustomers += result.merged.length;
        const failedIds = result.failed.map((item) => item.session_id);
        if (result.failed.length > 0) {
          failedGroups += 1;
          const remaining = regroup(group, [keepId, ...failedIds, ...separateIds]);
          replaceGroup(key, remaining ? { ...remaining, suggested_keep: keepId } : null);
          if (remaining) {
            setRoles((previous) => ({
              ...previous,
              [setKey(remaining.session_ids)]: Object.fromEntries(
                remaining.customers.map((c) => [c.session_id, c.session_id === keepId ? "keep" : separateIds.includes(c.session_id) ? "separate" : "merge"]),
              ),
            }));
            setFailures((previous) => ({ ...previous, [setKey(remaining.session_ids)]: result.failed.map((item) => item.message) }));
          }
        } else {
          mergedGroups += 1;
          // Customers left separate are no longer suggested with the kept one.
          await Promise.all(separateIds.map((id) => dismissDuplicateCustomerPair(keepId, id).catch(() => undefined)));
          replaceGroup(key, regroup(group, separateIds));
        }
      } catch (err) {
        if (shouldSuppressAuthError(err)) break;
        failedGroups += 1;
        setFailures((previous) => ({ ...previous, [key]: [err instanceof Error ? err.message : "Unable to merge this group."] }));
      }
      setProgress({ done: index + 1, total: queue.length });
    }
    setSummary({ merged: mergedGroups, customers: mergedCustomers, failed: failedGroups });
    if (showTutorial) setShowTutorial(false);
  };

  const closeDialog = () => {
    if (running) return;
    setDialogOpen(false);
    setConfirmed(false);
    setProgress(null);
    setSummary(null);
  };

  const addManualGroup = async () => {
    setManualError("");
    try {
      const group = await describeDuplicateCustomerSet(manualIds);
      const key = setKey(group.session_ids);
      setGroups((previous) => [group, ...previous.filter((g) => setKey(g.session_ids) !== key)]);
      setRoles((previous) => ({ ...previous, [key]: defaultRoles(group) }));
      setSelected((previous) => new Set(previous).add(key));
      setFilterId("");
      setManualIds([]);
      setShowManual(false);
    } catch (err) {
      if (!shouldSuppressAuthError(err)) setManualError(err instanceof Error ? err.message : "Unable to add this group.");
    }
  };

  const tutorialCanAdvance = tutorialStep === 3 || groups.length > 0;

  return (
    <section className="h-full overflow-y-auto bg-[#f7f9fc] p-4 text-slate-900 sm:p-5">
      <div className="mx-auto flex max-w-6xl flex-col gap-4">
        <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-black">Duplicate Customers</h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-600">
              Customers that were saved more than once, grouped together. Tick the groups you checked and click
              <strong> Merge selected</strong>. Each group becomes one customer with all the sales, invoices, payments and notes.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setTutorialStep(0);
                setShowTutorial(true);
              }}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 text-sm font-bold text-blue-800 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
            >
              <BookOpen className="h-4 w-4" /> How to use this page
            </button>
            <button
              type="button"
              onClick={() => void loadGroups()}
              disabled={loading || running}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Refresh
            </button>
          </div>
        </header>

        {listError ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">
            {listError}
          </p>
        ) : null}

        {/* Build a group by hand */}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <button
            type="button"
            onClick={() => setShowManual((open) => !open)}
            aria-expanded={showManual}
            className="text-sm font-bold text-blue-700 underline"
          >
            Not in the list? Make your own group
          </button>
          {showManual ? (
            <div className="mt-3 flex flex-col gap-3 sm:max-w-xl">
              <SearchableSelect
                value=""
                options={manualOptions}
                onChange={(id) => id && setManualIds((previous) => (previous.includes(id) ? previous : [...previous, id]))}
                disabled={contacts === null}
                placeholder={contacts === null ? "Loading customers…" : "Add a customer to the group"}
                searchPlaceholder="Search company, contact, phone, or address…"
              />
              {manualIds.length > 0 ? (
                <ul className="flex flex-wrap gap-2">
                  {manualIds.map((id) => (
                    <li key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-sm font-bold text-slate-800">
                      {contactName(id)}
                      <button
                        type="button"
                        onClick={() => setManualIds((previous) => previous.filter((value) => value !== id))}
                        aria-label={`Remove ${contactName(id)}`}
                        className="rounded-full p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
              {manualError ? <p role="alert" className="text-sm font-semibold text-red-700">{manualError}</p> : null}
              <button
                type="button"
                onClick={() => void addManualGroup()}
                disabled={manualIds.length < 2}
                className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg border-2 border-slate-300 bg-white px-4 text-sm font-bold text-slate-800 hover:border-emerald-600 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-4 w-4" /> Add as a group
              </button>
            </div>
          ) : null}
        </div>

        {/* Toolbar */}
        <div className="sticky top-0 z-10 flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:flex-row sm:items-center">
          <div className="min-w-0 sm:w-80">
            <SearchableSelect
              value={filterId}
              options={filterOptions}
              onChange={(id) => {
                setFilterId(id);
                setVisibleCount(PAGE_SIZE);
              }}
              disabled={loading}
              placeholder="Find a customer in these groups"
              searchPlaceholder="Type a company, contact, or phone…"
            />
          </div>
          {filterId ? (
            <button type="button" onClick={() => setFilterId("")} className="self-start text-xs font-bold text-blue-700 underline sm:self-center">
              Show all groups
            </button>
          ) : null}
          <label data-tutorial="group-select" className="flex items-center gap-2 text-sm font-bold text-slate-700">
            <input
              type="checkbox"
              checked={allShownSelected}
              disabled={selectableShown.length === 0 || running}
              onChange={(event) => {
                const on = event.target.checked;
                setSelected((previous) => {
                  const next = new Set(previous);
                  for (const group of selectableShown) {
                    if (on) next.add(setKey(group.session_ids));
                    else next.delete(setKey(group.session_ids));
                  }
                  return next;
                });
              }}
              className="h-5 w-5 accent-emerald-700"
            />
            Select all shown
          </label>
          <span className="text-sm font-bold text-slate-500 sm:ml-auto" aria-live="polite">
            {loading ? "Loading…" : `${filteredGroups.length} group${filteredGroups.length === 1 ? "" : "s"} · ${selectedGroups.length} selected`}
          </span>
          <button
            type="button"
            data-tutorial="merge-selected"
            onClick={() => setDialogOpen(true)}
            disabled={selectedGroups.length === 0 || running}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-emerald-700 px-5 text-sm font-black text-white hover:bg-emerald-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
          >
            Merge selected{selectedGroups.length > 0 ? ` (${selectedGroups.length})` : ""}
          </button>
        </div>

        {/* Groups */}
        <ul data-tutorial="group-list" className="flex flex-col gap-3" aria-label="Possible duplicate groups">
          {!loading && filteredGroups.length === 0 && !listError ? (
            <li className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
              <Users className="h-8 w-8 text-slate-400" />
              <p className="text-base font-bold text-slate-800">No possible duplicates found.</p>
            </li>
          ) : null}
          {shownGroups.map((group, groupIndex) => {
            const key = setKey(group.session_ids);
            const groupRoles = rolesFor(group);
            const mergeCount = mergeIdsFor(group).length;
            const keep = group.customers.find((c) => groupRoles[c.session_id] === "keep");
            const isSelected = selected.has(key) && mergeCount > 0;
            const groupFailures = failures[key] ?? [];
            const titleId = `dup-group-${groupIndex}`;
            return (
              <li
                key={key}
                aria-labelledby={titleId}
                className={`rounded-xl border-2 bg-white p-3 shadow-sm sm:p-4 ${
                  groupFailures.length > 0 ? "border-red-300" : isSelected ? "border-emerald-600" : "border-slate-200"
                }`}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <label className="flex items-center gap-2 text-sm font-black text-slate-900">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={mergeCount === 0 || running}
                      onChange={(event) => toggleSelected(key, event.target.checked)}
                      className="h-5 w-5 accent-emerald-700"
                      aria-describedby={titleId}
                    />
                    Merge this group
                  </label>
                  <span id={titleId} className="text-sm text-slate-600">
                    {group.customers.length} customers
                    {keep ? <> · keeps <strong className="text-slate-900">{keep.company || "Unnamed customer"}</strong></> : null}
                    {mergeCount > 0 ? ` · merges ${mergeCount} into it` : " · nothing to merge"}
                  </span>
                  <span className="flex flex-wrap gap-1">
                    {group.matched_fields.map((field) => (
                      <span key={field} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                        {MATCH_LABELS[field] || field}
                      </span>
                    ))}
                  </span>
                  <button
                    type="button"
                    onClick={() => void dismissGroup(group)}
                    disabled={busyKey === key || running}
                    className="ml-auto inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:opacity-50"
                  >
                    <X className="h-4 w-4" /> {busyKey === key ? "Saving…" : "Not duplicates"}
                  </button>
                </div>

                {groupFailures.length > 0 ? (
                  <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
                    <p className="flex items-center gap-2 font-black">
                      <AlertTriangle className="h-4 w-4 shrink-0" /> Some customers in this group could not be merged. Send a screenshot of this message to the system admin.
                    </p>
                    <details className="mt-1 text-xs">
                      <summary className="cursor-pointer font-semibold">Details for the admin</summary>
                      <ul className="mt-1 list-disc pl-5">
                        {groupFailures.map((message) => <li key={message}>{message}</li>)}
                      </ul>
                    </details>
                  </div>
                ) : null}

                <ul data-tutorial={groupIndex === 0 ? "group-roles" : undefined} className="mt-3 flex flex-col gap-2">
                  {group.customers.map((customer) => {
                    const role = groupRoles[customer.session_id] ?? "merge";
                    return (
                      <li
                        key={customer.session_id}
                        className={`grid gap-2 rounded-lg border px-3 py-2.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center ${
                          role === "keep" ? "border-emerald-300 bg-emerald-50" : role === "separate" ? "border-slate-200 bg-slate-50 opacity-70" : "border-slate-200"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 break-words text-sm font-black text-slate-900">
                            {customer.company || "Unnamed customer"}
                            <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-slate-600 ring-1 ring-slate-200">
                              {customer.sales_count.toLocaleString()} sale{customer.sales_count === 1 ? "" : "s"}
                            </span>
                          </p>
                          <p className="mt-0.5 break-words text-xs text-slate-600">{detailLine(customer).join(" · ") || "No other details"}</p>
                        </div>
                        <div role="radiogroup" aria-label={`What to do with ${customer.company || "this customer"}`} className="flex flex-wrap gap-1">
                          {ROLE_LABELS.map(([value, label]) => (
                            <button
                              key={value}
                              type="button"
                              role="radio"
                              aria-checked={role === value}
                              disabled={running}
                              onClick={() => setRole(group, customer.session_id, value)}
                              className={`inline-flex min-h-9 items-center gap-1 rounded-md border px-2.5 text-xs font-bold focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 disabled:opacity-50 ${
                                role === value
                                  ? value === "keep"
                                    ? "border-emerald-700 bg-emerald-700 text-white"
                                    : value === "merge"
                                      ? "border-blue-700 bg-blue-700 text-white"
                                      : "border-slate-600 bg-slate-600 text-white"
                                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                              }`}
                            >
                              {role === value && value === "keep" ? <CircleCheck className="h-3.5 w-3.5" /> : null}
                              {label}
                            </button>
                          ))}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </li>
            );
          })}
          {filteredGroups.length > visibleCount ? (
            <li>
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                className="w-full rounded-lg border border-slate-300 bg-white py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                Show more ({filteredGroups.length - visibleCount} left)
              </button>
            </li>
          ) : null}
        </ul>

      </div>

      {/* Confirm and progress */}
      {dialogOpen ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="bulk-merge-title" className="w-full max-w-md rounded-xl bg-white p-5 shadow-2xl">
            <h2 id="bulk-merge-title" className="text-lg font-black text-slate-900">
              {summary ? "Done" : running ? "Merging…" : `Merge ${selectedGroups.length} group${selectedGroups.length === 1 ? "" : "s"}?`}
            </h2>
            {summary ? (
              <div className="mt-3 flex flex-col gap-2 text-sm text-slate-700" aria-live="polite">
                <p className="flex items-center gap-2 font-bold text-emerald-800">
                  <CircleCheck className="h-5 w-5" /> {summary.customers.toLocaleString()} duplicate customer{summary.customers === 1 ? "" : "s"} merged in {summary.merged} group{summary.merged === 1 ? "" : "s"}.
                </p>
                {summary.failed > 0 ? (
                  <p className="font-bold text-red-700">
                    {summary.failed} group{summary.failed === 1 ? "" : "s"} could not be fully merged. They are marked in red in the list.
                  </p>
                ) : null}
              </div>
            ) : running && progress ? (
              <div className="mt-3" aria-live="polite">
                <p className="text-sm text-slate-700">
                  Merging group {Math.min(progress.done + 1, progress.total)} of {progress.total}. Keep this page open.
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full bg-emerald-600 transition-[width]" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                </div>
              </div>
            ) : (
              <>
                <ul className="mt-3 flex list-disc flex-col gap-1.5 pl-5 text-sm text-slate-700">
                  <li>
                    {selectedCustomerCount.toLocaleString()} customer{selectedCustomerCount === 1 ? "" : "s"} will be merged into the {selectedGroups.length} customer{selectedGroups.length === 1 ? "" : "s"} marked “Keep”.
                  </li>
                  <li>Their sales, invoices, payments and notes move to the kept customer. Nothing is lost.</li>
                  <li>Phone, address, TIN and other details the kept customer is missing are copied over. Where both have a value, the kept customer’s value stays.</li>
                  <li>This cannot be undone.</li>
                </ul>
                <label className="mt-4 flex items-start gap-3 text-sm font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                    className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-700"
                  />
                  Yes, I checked these groups. They are the same customers.
                </label>
              </>
            )}
            <div className="mt-5 flex justify-end gap-2">
              {summary ? (
                <button type="button" onClick={closeDialog} className="min-h-11 rounded-lg bg-slate-900 px-5 text-sm font-black text-white hover:bg-slate-800">
                  Close
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={closeDialog}
                    disabled={running}
                    className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => void runBulkMerge()}
                    disabled={!confirmed || running}
                    className="min-h-11 rounded-lg bg-emerald-700 px-5 text-sm font-black text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
                  >
                    {running ? "Merging…" : "Merge now"}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {showTutorial ? (
        <>
          {spotlightBounds ? (
            <div
              aria-hidden="true"
              className="pointer-events-none fixed z-[60] rounded-xl border-4 border-cyan-300 shadow-[0_0_0_9999px_rgba(15,23,42,0.55)] transition-[top,left,width,height] duration-200 motion-reduce:transition-none"
              style={spotlightBounds}
            />
          ) : null}
          <aside
            aria-label="How to use this page"
            aria-live="polite"
            className="fixed bottom-4 left-1/2 z-[61] w-[min(94vw,32rem)] -translate-x-1/2 rounded-xl border border-blue-200 bg-white p-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-black uppercase tracking-wide text-blue-700">
                  Step {tutorialStep + 1} of {PAGE_TUTORIAL_STEPS.length}
                </p>
                <h2 className="mt-1 text-lg font-black text-slate-900">{PAGE_TUTORIAL_STEPS[tutorialStep].title}</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowTutorial(false)}
                aria-label="Close guide"
                className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-2 text-sm leading-5 text-slate-700">{PAGE_TUTORIAL_STEPS[tutorialStep].body}</p>
            {!spotlightBounds ? (
              <p className="mt-2 text-xs font-semibold text-amber-800">
                {loading
                  ? "Loading the list…"
                  : groups.length === 0
                    ? "There are no possible duplicates right now. Click Refresh, or close this guide."
                    : "This part is not on the screen yet."}
              </p>
            ) : null}
            <div className="mt-4 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setTutorialStep((step) => Math.max(0, step - 1))}
                disabled={tutorialStep === 0}
                className="inline-flex items-center gap-1 rounded-md border border-slate-300 px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (tutorialStep === PAGE_TUTORIAL_STEPS.length - 1) setShowTutorial(false);
                  else if (tutorialCanAdvance) setTutorialStep((step) => step + 1);
                }}
                disabled={tutorialStep !== PAGE_TUTORIAL_STEPS.length - 1 && !tutorialCanAdvance}
                className="inline-flex items-center gap-1 rounded-md bg-blue-700 px-4 py-2 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {tutorialStep === PAGE_TUTORIAL_STEPS.length - 1 ? "Done" : "Next"}
                {tutorialStep < PAGE_TUTORIAL_STEPS.length - 1 ? <ChevronRight className="h-4 w-4" /> : null}
              </button>
            </div>
          </aside>
        </>
      ) : null}
    </section>
  );
}
