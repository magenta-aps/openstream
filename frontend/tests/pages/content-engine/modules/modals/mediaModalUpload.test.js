import { beforeEach, describe, expect, it, vi } from "vitest";

// handleUploadSubmit talks to the backend through genericFetch and reports
// through showToast. Both are replaced; the rest of utils.js stays real.
vi.mock("../../../../../src/assets/utils/utils.js", async (importOriginal) => ({
  ...(await importOriginal()),
  genericFetch: vi.fn(),
  showToast: vi.fn(),
}));

import {
  genericFetch,
  showToast,
} from "../../../../../src/assets/utils/utils.js";
import { handleUploadSubmit } from "../../../../../src/assets/pages/content-engine/modules/modals/mediaModal.js";

// The parts of the upload modal handleUploadSubmit reads.
function uploadModal(files, title = "") {
  return {
    formElements: {
      file: { files },
      title: { value: title },
      category: { value: "5" },
    },
  };
}

// What each request carried. The browser reads a FormData body when fetch is
// called, so the entries are copied at that moment rather than afterwards.
let requests;

beforeEach(() => {
  requests = [];
  vi.mocked(genericFetch).mockImplementation(async (path, method, body) => {
    requests.push({ path, method, entries: [...body.entries()] });
  });
});

const fieldsOf = (request, name) =>
  request.entries.filter(([key]) => key === name).map(([, value]) => value);

describe("handleUploadSubmit", () => {
  it("uploads a single file under the title the user typed", async () => {
    const file = new File(["png"], "logo.png");

    const ok = await handleUploadSubmit(
      uploadModal([file], "  Company logo  "),
      { branch_id: "3" },
      new Set(["1"]),
    );

    expect(ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe("POST");
    expect(fieldsOf(requests[0], "title")).toEqual(["Company logo"]);
    expect(fieldsOf(requests[0], "file")).toEqual([file]);
    expect(fieldsOf(requests[0], "category")).toEqual(["5"]);
    expect(fieldsOf(requests[0], "tags[]")).toEqual(["1"]);
  });

  it("refuses a single file without a title", async () => {
    const ok = await handleUploadSubmit(
      uploadModal([new File(["png"], "logo.png")], "   "),
      { branch_id: "3" },
      new Set(),
    );

    expect(ok).toBe(false);
    expect(requests).toHaveLength(0);
    expect(showToast).toHaveBeenCalledWith(
      "The file must have a name",
      "Error",
    );
  });

  it("sends each file of a multi-file upload in a request of its own", async () => {
    // Every request must carry exactly one file and its title. Sharing one
    // FormData across the requests made each one re-send every file before
    // it: Django reads the last value, so the right file was stored, but the
    // bytes sent grew with the square of the number of files.
    const files = [
      new File(["a"], "first.png"),
      new File(["b"], "second.png"),
      new File(["c"], "third.png"),
    ];

    const ok = await handleUploadSubmit(
      uploadModal(files),
      { branch_id: "3" },
      new Set(["1"]),
    );

    expect(ok).toBe(true);
    expect(requests).toHaveLength(3);
    requests.forEach((request, i) => {
      expect(fieldsOf(request, "file")).toEqual([files[i]]);
      expect(fieldsOf(request, "title")).toEqual([
        files[i].name.replace(".png", ""),
      ]);
      expect(fieldsOf(request, "category")).toEqual(["5"]);
      expect(fieldsOf(request, "tags[]")).toEqual(["1"]);
    });
  });

  it("reports the failure when one of several uploads is rejected", async () => {
    vi.mocked(genericFetch)
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ message: "File too large" });

    const ok = await handleUploadSubmit(
      uploadModal([new File(["a"], "a.png"), new File(["b"], "b.png")]),
      { branch_id: "3" },
      new Set(),
    );

    expect(ok).toBe(false);
    expect(showToast).toHaveBeenCalledWith("File too large", "Error");
  });
});
