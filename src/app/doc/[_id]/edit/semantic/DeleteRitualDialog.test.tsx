// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDay as formatRestoreUntil } from "@/app/gd/rituals/deleted/format";
import { DOWNLOADED_COPIES } from "@/app/gd/rituals/feedback";
import type { SqlRitualDeletionInfo } from "@/doc/sqlLifecycle";

import UiRichText from "@/i18n/UiRichText";
import DeleteRitualDialog, { deletionAudience } from "./DeleteRitualDialog";

function audience(info: SqlRitualDeletionInfo) {
  const { container, unmount } = render(
    <UiRichText {...deletionAudience(info)} components={{ name: <bdi /> }} />,
  );
  const text = container.textContent;
  unmount();
  return text;
}
const actions = vi.hoisted(() => ({
  loadRitualDeletion: vi.fn(),
  deleteRitual: vi.fn(),
  restoreRitual: vi.fn(),
}));
vi.mock("@/app/gd/rituals/lifecycleActions", () => actions);

const ritualId = "019a0000-0000-7000-8000-000000000101";
const info = (
  overrides: Partial<SqlRitualDeletionInfo> = {},
): SqlRitualDeletionInfo => ({
  ritualId,
  title: "Zelator 1=10 (sample)",
  scope: { kind: "temple", templeId: "example", minGrade: 1 },
  scopeName: "Example",
  canDelete: true,
  restoreUntil: new Date("2026-11-30T12:00:00Z"),
  ...overrides,
});

beforeEach(() => {
  actions.loadRitualDeletion.mockReset().mockResolvedValue(info());
  actions.deleteRitual.mockReset().mockResolvedValue({ ok: true });
});
afterEach(cleanup);

const show = (
  props: Partial<React.ComponentProps<typeof DeleteRitualDialog>> = {},
) => {
  const onDeleted = vi.fn();
  const onClose = vi.fn();
  render(
    <DeleteRitualDialog
      ritualId={ritualId}
      actorId="me"
      open
      onClose={onClose}
      onDeleted={onDeleted}
      {...props}
    />,
  );
  return { onDeleted, onClose };
};
const deleteButton = () =>
  screen.getByRole("button", { name: "Delete" }) as HTMLButtonElement;

describe("deletionAudience", () => {
  it("names who loses the ritual for each kind of scope", () => {
    expect(audience(info())).toBe(
      "Members of Example at grade 1 and above lose online access now.",
    );
    expect(audience(info({ scopeName: "" }))).toBe(
      "Members of this temple at grade 1 and above lose online access now.",
    );
    expect(
      audience(
        info({ scope: { kind: "group", groupId: "g" }, scopeName: "Circle" }),
      ),
    ).toBe("Members of the group Circle lose online access now.");
    expect(
      audience(info({ scope: { kind: "group", groupId: "g" }, scopeName: "" })),
    ).toBe("Members of the group (unnamed) lose online access now.");
    expect(audience(info({ scope: { kind: "public" }, scopeName: "" }))).toBe(
      "Everyone loses online access now, signed in or not.",
    );
  });
});

describe("formatRestoreUntil", () => {
  it("formats the server's moment as a UTC date", () => {
    expect(formatRestoreUntil(new Date("2026-11-30T12:00:00Z"))).toBe(
      "30 November 2026",
    );
    // Late on 30 November in UTC is already 1 December further east.
    expect(formatRestoreUntil(new Date("2026-11-30T23:30:00Z"))).toBe(
      "30 November 2026",
    );
    expect(formatRestoreUntil(new Date("2026-12-01T00:30:00Z"))).toBe(
      "1 December 2026",
    );
  });
});

describe("DeleteRitualDialog", () => {
  it("says who loses the ritual and what happens to downloaded copies, then deletes", async () => {
    const { onDeleted } = show();
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(
      await screen.findByRole("heading", {
        name: "Delete “Zelator 1=10 (sample)”?",
      }),
    ).toBeTruthy();
    expect(actions.loadRitualDeletion).toHaveBeenCalledWith(ritualId);
    const body = screen.getByText(
      (_, el) =>
        el?.tagName === "P" &&
        Boolean(el.textContent?.includes("lose online access now")),
    ).textContent;
    expect(body).toContain(
      "Members of Example at grade 1 and above lose online access now.",
    );
    expect(body).toContain(DOWNLOADED_COPIES);
    expect(body).toContain(
      "A downloaded copy may stay readable until the device learns of the deletion. It locks no later than 14 days after the server last confirmed access.",
    );
    expect(body).toContain(
      "You can restore it from Recently deleted until 30 November 2026; after that it is gone for good.",
    );
    expect(screen.queryByText(/unsaved changes/)).toBeNull();
    expect(screen.queryByText("Loading…")).toBeNull();
    fireEvent.click(deleteButton());
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(ritualId));
    expect(actions.deleteRitual).toHaveBeenCalledWith({
      ritualId,
      expectedActorId: "me",
    });
  });

  it("shows the server's date, whatever the browser's clock says", async () => {
    // Not 30 days from any clock here: only the server's answer can say it.
    actions.loadRitualDeletion.mockResolvedValue(
      info({ restoreUntil: new Date("2027-03-14T08:00:00Z") }),
    );
    show();
    await screen.findByText(
      (_, el) =>
        el?.tagName === "P" &&
        Boolean(el.textContent?.includes("lose online access now")),
    );
    expect(
      screen.getByText(
        (_, el) =>
          el?.tagName === "P" &&
          Boolean(el.textContent?.includes("lose online access now")),
      ).textContent,
    ).toContain(
      "You can restore it from Recently deleted until 14 March 2027; after that it is gone for good.",
    );
  });

  it("warns about unsaved changes and offers the draft for download", async () => {
    const onDownloadDraft = vi.fn();
    show({ unsavedChanges: true, onDownloadDraft });
    expect(
      await screen.findByText(
        "Your unsaved changes stay on this device as a draft.",
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download draft" }));
    expect(onDownloadDraft).toHaveBeenCalledOnce();
    expect(deleteButton().disabled).toBe(false);
  });

  it("warns about unsaved changes without a download button when none is offered", async () => {
    show({ unsavedChanges: true });
    await screen.findByText(/unsaved changes stay on this device/);
    expect(screen.queryByRole("button", { name: "Download draft" })).toBeNull();
  });

  it("explains and disables Delete for a public ritual the caller cannot delete", async () => {
    actions.loadRitualDeletion.mockResolvedValue(
      info({ scope: { kind: "public" }, scopeName: "", canDelete: false }),
    );
    show();
    expect(
      await screen.findByText(
        "Only a site administrator can delete a public ritual.",
      ),
    ).toBeTruthy();
    expect(screen.getByText(/Everyone loses online access now/)).toBeTruthy();
    expect(deleteButton().disabled).toBe(true);
    fireEvent.click(deleteButton());
    expect(actions.deleteRitual).not.toHaveBeenCalled();
  });

  it("shows a refusal from the server and stays open", async () => {
    actions.deleteRitual.mockResolvedValue({
      ok: false,
      message: "You do not have permission to do this to this ritual.",
    });
    const { onDeleted } = show();
    await screen.findByRole("heading", {
      name: "Delete “Zelator 1=10 (sample)”?",
    });
    fireEvent.click(deleteButton());
    expect(
      await screen.findByText(
        "You do not have permission to do this to this ritual.",
      ),
    ).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
    // Delete can be tried again.
    expect(deleteButton().disabled).toBe(false);
  });

  it("says the ritual could not be deleted when the action throws", async () => {
    actions.deleteRitual.mockRejectedValue(new Error("offline"));
    const { onDeleted } = show();
    await screen.findByRole("heading", {
      name: "Delete “Zelator 1=10 (sample)”?",
    });
    fireEvent.click(deleteButton());
    expect(
      await screen.findByText(
        "The ritual could not be deleted. Check your connection and try again.",
      ),
    ).toBeTruthy();
    expect(onDeleted).not.toHaveBeenCalled();
    expect(deleteButton().disabled).toBe(false);
  });

  it("disables Cancel and Delete while deleting", async () => {
    let finish: (value: { ok: true }) => void = () => {};
    actions.deleteRitual.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const { onDeleted } = show();
    await screen.findByRole("heading", {
      name: "Delete “Zelator 1=10 (sample)”?",
    });
    fireEvent.click(deleteButton());
    await waitFor(() => expect(deleteButton().disabled).toBe(true));
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    finish({ ok: true });
    await waitFor(() => expect(onDeleted).toHaveBeenCalledWith(ritualId));
  });

  it("says the ritual could not be loaded when the load returns nothing", async () => {
    actions.loadRitualDeletion.mockResolvedValue(null);
    show();
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
    expect(screen.getByText("Delete ritual")).toBeTruthy();
    expect(deleteButton().disabled).toBe(true);
  });

  it("says the ritual could not be loaded when the load throws", async () => {
    actions.loadRitualDeletion.mockRejectedValue(new Error("offline"));
    show();
    expect(await screen.findByText(/could not be loaded/)).toBeTruthy();
    expect(deleteButton().disabled).toBe(true);
    expect(screen.queryByText("Loading…")).toBeNull();
  });

  it("loads nothing while closed and closes from Cancel", async () => {
    const { onClose } = show({ open: false });
    expect(actions.loadRitualDeletion).not.toHaveBeenCalled();
    cleanup();
    const second = show();
    await screen.findByRole("heading", {
      name: "Delete “Zelator 1=10 (sample)”?",
    });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(second.onClose).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores a load that finishes after the dialog has moved on", async () => {
    const pending: Array<{
      resolve: (value: SqlRitualDeletionInfo | null) => void;
      reject: (error: Error) => void;
    }> = [];
    actions.loadRitualDeletion.mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          pending.push({ resolve, reject });
        }),
    );
    const view = render(
      <DeleteRitualDialog
        ritualId={ritualId}
        actorId="me"
        open
        onClose={() => {}}
      />,
    );
    const other = "019a0000-0000-7000-8000-000000000102";
    view.rerender(
      <DeleteRitualDialog
        ritualId={other}
        actorId="me"
        open
        onClose={() => {}}
      />,
    );
    await waitFor(() => expect(pending).toHaveLength(2));
    // The first ritual's answer arrives late and is dropped.
    pending[0].resolve(info({ title: "Neophyte 0=0 (sample)" }));
    pending[1].resolve(info({ ritualId: other }));
    expect(
      await screen.findByRole("heading", {
        name: "Delete “Zelator 1=10 (sample)”?",
      }),
    ).toBeTruthy();
    expect(screen.queryByText(/Neophyte/)).toBeNull();
    // A late failure after closing changes nothing either.
    view.rerender(
      <DeleteRitualDialog
        ritualId={ritualId}
        actorId="me"
        open
        onClose={() => {}}
      />,
    );
    await waitFor(() => expect(pending).toHaveLength(3));
    view.rerender(
      <DeleteRitualDialog
        ritualId={ritualId}
        actorId="me"
        open={false}
        onClose={() => {}}
      />,
    );
    pending[2].reject(new Error("offline"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });

  it("goes to the rituals list with the ID by default", async () => {
    const assign = vi.fn();
    const original = window.location;
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...original, assign },
    });
    try {
      render(
        <DeleteRitualDialog
          ritualId={ritualId}
          actorId="me"
          open
          onClose={() => {}}
        />,
      );
      await screen.findByRole("heading", {
        name: "Delete “Zelator 1=10 (sample)”?",
      });
      fireEvent.click(deleteButton());
      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith(`/gd/rituals?deleted=${ritualId}`),
      );
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: original,
      });
    }
  });
});

const localeRouter = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => localeRouter }));

import LocaleProvider from "@/i18n/LocaleProvider";
import { messages as hebrew } from "@/locales/he/messages.js";

it("shows complete Hebrew audience, download expiry and server UTC deadline without translating the title", async () => {
  actions.loadRitualDeletion.mockResolvedValue(
    info({
      title: "Opening <script> & סיום",
      scope: { kind: "group", groupId: "circle" },
      scopeName: "Circle & מעגל",
      restoreUntil: new Date("2026-11-30T23:59:59Z"),
    }),
  );
  render(
    <LocaleProvider locale="he" messages={hebrew} policy="private">
      <DeleteRitualDialog
        ritualId={ritualId}
        actorId="me"
        open
        onClose={() => {}}
      />
    </LocaleProvider>,
  );
  const heading = await screen.findByRole("heading", {
    name: "למחוק את ״Opening <script> & סיום״?",
  });
  expect(heading.querySelector("bdi")?.textContent).toBe(
    "Opening <script> & סיום",
  );
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain(
    "חברי הקבוצה Circle & מעגל מאבדים מיד את הגישה לטקס באתר.",
  );
  expect(dialog.textContent).toContain("עד שהמכשיר יתעדכן שהטקס נמחק");
  expect(dialog.textContent).toContain(
    "14 יום מהפעם האחרונה שבה השרת אישר את הגישה",
  );
  expect(dialog.textContent).toContain("עד 30 בנובמבר 2026");
  expect(dialog.textContent).toContain("לאחר מכן הוא יימחק לצמיתות");
  expect(dialog.querySelector("script")).toBeNull();
});

it("returns to the Hebrew catalog with only the ritual ID after deletion", async () => {
  const assign = vi.fn();
  const original = window.location;
  Object.defineProperty(window, "location", {
    configurable: true,
    value: { ...original, assign },
  });
  try {
    render(
      <LocaleProvider locale="he" messages={hebrew} policy="private">
        <DeleteRitualDialog
          ritualId={ritualId}
          actorId="me"
          open
          onClose={() => {}}
        />
      </LocaleProvider>,
    );
    await screen.findByRole("heading", {
      name: "למחוק את ״Zelator 1=10 (sample)״?",
    });
    fireEvent.click(screen.getByRole("button", { name: "מחיקה" }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith("/he/gd/rituals?deleted=" + ritualId),
    );
  } finally {
    Object.defineProperty(window, "location", {
      configurable: true,
      value: original,
    });
  }
});
