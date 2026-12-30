import { describe, expect, it } from "vitest";
import {
  classifyChatFile,
  validateChatFileClient,
  CHAT_MAX_IMAGE_BYTES,
} from "../lib/chatMediaLimits";
import { chatAttachmentDownloadPath, resolveMediaUrl } from "../lib/mediaUrl";

function fakeFile(name: string, type: string, size: number): File {
  const blob = new Blob([new Uint8Array(size)], { type });
  return new File([blob], name, { type });
}

describe("chat media helpers", () => {
  it("classifies image and pdf attachments", () => {
    expect(classifyChatFile(fakeFile("photo.jpg", "image/jpeg", 10))).toBe("image");
    expect(classifyChatFile(fakeFile("bill.pdf", "application/pdf", 10))).toBe("document");
    expect(classifyChatFile(fakeFile("virus.exe", "application/octet-stream", 10))).toBeNull();
  });

  it("rejects oversized images", () => {
    const big = fakeFile("huge.jpg", "image/jpeg", CHAT_MAX_IMAGE_BYTES + 1);
    expect(validateChatFileClient(big)).toMatch(/too large/i);
  });

  it("builds authenticated chat download paths", () => {
    expect(chatAttachmentDownloadPath(12, 34)).toContain("/chat/12/messages/34/download/");
    expect(resolveMediaUrl("https://cdn.example/a.jpg")).toBe("https://cdn.example/a.jpg");
    expect(resolveMediaUrl("/media/chat/a.jpg")).toContain("/media/chat/a.jpg");
  });
});
