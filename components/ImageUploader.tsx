import { uploadToCloudinary } from "@/lib/uploadToCloudinary";
import { useState } from "react";

interface ImageUploaderProps {
  onSuccess?: (url: string) => void;
}

export default function ImageUploader({ onSuccess }: ImageUploaderProps) {
  const [status, setStatus] = useState<string>("");

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      setStatus("Uploading image...");
      const url = await uploadToCloudinary(file);
      setStatus("Image uploaded successfully! ✅");
      if (onSuccess) onSuccess(url as string);
    } catch (error) {
      console.error("Error uploading image:", error);
      setStatus("Image upload failed ❌");
    }
  };

  return (
    <div className="w-full">
      <label className="flex flex-col items-center justify-center w-full h-36 border-2 border-dashed border-fuchsia-400/25 rounded-xl cursor-pointer bg-fuchsia-400/5 hover:border-fuchsia-400/50 hover:bg-fuchsia-400/10 transition">
        <div className="flex flex-col items-center justify-center">
          <svg
            className="w-8 h-8 mb-2 text-gray-400"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 16l4-4a3 3 0 014 0l4 4m-2-2l1.5-1.5a3 3 0 014 0L21 16m-9-12h.01M4 20h16a2 2 0 002-2V6a2 2 0 00-2-2H4a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          <p className="text-sm text-gray-400">Click to upload thumbnail</p>
        </div>
        <input
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />
      </label>
      {status && <p className="mt-3 text-sm text-gray-400">{status}</p>}
    </div>
  );
}
