import { beforeEach, describe, expect, it, vi } from "vitest";
import { renameLibraryFile } from "@editor/services/renameStoredFile";
import type { FileId } from "@editor/types/file";
import type { StirlingFileStub } from "@editor/types/fileContext";

const state = vi.hoisted(() => ({
  calls: [] as string[],
  names: new Map<string, string>(),
  upload: vi.fn(),
  updateMetadata: vi.fn(),
}));

vi.mock("@editor/services/fileStorage", () => ({
  fileStorage: { updateFileMetadata: state.updateMetadata },
}));
vi.mock("@editor/services/serverStorageUpload", () => ({
  uploadHistoryChain: state.upload,
}));

const stub = (overrides: Partial<StirlingFileStub> = {}): StirlingFileStub => ({
  id: "leaf" as FileId,
  originalFileId: "root",
  name: "report.pdf",
  isLeaf: true,
  versionNumber: 1,
  type: "application/pdf",
  size: 551,
  lastModified: 123,
  remoteStorageId: 7,
  remoteOwnedByCurrentUser: true,
  ...overrides,
});

describe("renameLibraryFile", () => {
  beforeEach(() => {
    state.calls = [];
    state.names.clear();
    state.updateMetadata.mockReset();
    state.updateMetadata.mockImplementation(
      async (id: string, updates: Partial<StirlingFileStub>) => {
        if (updates.name) state.names.set(id, updates.name);
        return true;
      },
    );
    state.upload.mockReset();
    state.upload.mockImplementation(
      async (rootId: string, remoteId: number) => {
        state.calls.push(
          `upload ${rootId}->${remoteId} as ${state.names.get("leaf")}`,
        );
        return { remoteId, updatedAt: 999, chain: [stub()] };
      },
    );
  });

  it("saves a renamed server file back to its server record", async () => {
    const updateStub = vi.fn();

    await expect(
      renameLibraryFile(stub(), "renamed.pdf", updateStub),
    ).resolves.toBe(true);

    expect(state.calls).toEqual(["upload root->7 as renamed.pdf"]);
    expect(updateStub).toHaveBeenCalledWith("leaf", {
      name: "renamed.pdf",
      quickKey: "renamed.pdf|551|123",
    });
    expect(updateStub).toHaveBeenCalledWith("leaf", {
      remoteStorageUpdatedAt: 999,
    });
    expect(state.updateMetadata).toHaveBeenCalledWith("leaf", {
      remoteStorageUpdatedAt: 999,
    });
  });

  it("puts the old name back when the server save fails", async () => {
    const failure = new Error("server down");
    state.upload.mockRejectedValue(failure);
    const updateStub = vi.fn();

    await expect(
      renameLibraryFile(stub(), "renamed.pdf", updateStub),
    ).rejects.toBe(failure);

    expect(state.names.get("leaf")).toBe("report.pdf");
    expect(updateStub).toHaveBeenLastCalledWith("leaf", {
      name: "report.pdf",
      quickKey: "report.pdf|551|123",
    });
  });

  it.each([
    ["a browser-only file", { remoteStorageId: undefined }],
    ["a file shared by someone else", { remoteOwnedByCurrentUser: false }],
  ])("renames %s without touching the server", async (_label, overrides) => {
    await expect(
      renameLibraryFile(stub(overrides), "renamed.pdf", vi.fn()),
    ).resolves.toBe(true);

    expect(state.names.get("leaf")).toBe("renamed.pdf");
    expect(state.upload).not.toHaveBeenCalled();
  });
});
