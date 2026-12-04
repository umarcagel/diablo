/** The choices in the Attach sheet. A bottom sheet, so there is no 3-button limit like an Android pop-up. */
export type AttachChoice = "camera" | "gallery" | "file" | "phone" | "docchat" | "pdf-maker" | "mode";

export const ATTACH_CHOICES: { id: AttachChoice; label: string; hint: string; icon: string }[] = [
  { id: "file", label: "File", hint: "PDF, Word, Excel, text or video", icon: "attach-file" },
  { id: "phone", label: "Find on my phone", hint: "Search names and contents, then pick", icon: "manage-search" },
  { id: "docchat", label: "Ask about a document", hint: "PDF, Word, Excel or PowerPoint on your phone", icon: "menu-book" },
  { id: "gallery", label: "Photo or video from gallery", hint: "", icon: "photo-library" },
  { id: "camera", label: "Take a photo", hint: "", icon: "photo-camera" },
  { id: "pdf-maker", label: "Many pictures into one PDF", hint: "Up to 200 pictures", icon: "picture-as-pdf" },
  { id: "mode", label: "How Diablo answers", hint: "Auto, Quick, Deep or Private", icon: "auto-awesome" },
];
