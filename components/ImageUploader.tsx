import { useToast } from "@/components/Toast";
import { useUploadDraftScope } from "@/components/UploadDraftScope";
import { uploadToCloudinary } from "@/lib/uploadToCloudinary";
import { useState } from "react";
import { ImageUp } from "lucide-react";

interface ImageUploaderProps {
  onSuccess?: (url: string) => void;
  label?: string;
}

export default function ImageUploader({
  onSuccess,
  label = "Choose a thumbnail",
}: ImageUploaderProps) {
  const toast = useToast();
  const [busy,setBusy] = useState(false);
  const scope = useUploadDraftScope();
  const [status, setStatus] = useState<string>("");

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || busy) return;
    setBusy(true);

    try {
      setStatus("Uploading image...");
      const url = await uploadToCloudinary(file, scope);
      setStatus("Image uploaded");
      toast.success("Image uploaded.");
      if (onSuccess) onSuccess(url as string);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image upload failed";
      setStatus(message);
      toast.error(message);
    } finally { setBusy(false); }
  };

  return (
    <div className="w-full">
      <label className="flex h-36 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 glass-inset text-[#a1a1a6] transition-colors hover:border-white/40 hover:bg-white/15">
        <div className="flex flex-col items-center justify-center">
          <ImageUp size={20} strokeWidth={1.5} className="mb-3" />
          <p className="text-sm">{label}</p>
        </div>
        <input
          disabled={busy}
          type="file"
          accept="image/*"
          aria-label={label}
          onChange={handleFileChange}
          className="sr-only"
        />
      </label>
      {status && (
        <p className="mt-3 text-sm text-[#a1a1a6]" role="status">
          {status}
        </p>
      )}
    </div>
  );
}
