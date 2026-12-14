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
  const [status, setStatus] = useState<string>("");

  const handleFileChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setStatus("Uploading image...");
      const url = await uploadToCloudinary(file);
      setStatus("Image uploaded");
      if (onSuccess) onSuccess(url as string);
    } catch (error) {
      console.error("Error uploading image:", error);
      setStatus("Image upload failed");
    }
  };

  return (
    <div className="w-full">
      <label className="flex h-36 w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-white/20 glass-inset text-[#a1a1a6] transition-colors hover:border-white/40 hover:bg-white/15">
        <div className="flex flex-col items-center justify-center">
          <ImageUp size={20} strokeWidth={1.5} className="mb-3" />
          <p className="text-sm">{label}</p>
        </div>
        <input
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
