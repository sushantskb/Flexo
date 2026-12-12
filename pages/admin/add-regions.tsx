"use client";

import { useState } from "react";
import axios from "axios";
import { AiOutlineArrowLeft } from "react-icons/ai";
import { Save, Loader2 } from "lucide-react";
import { useToast } from "@/components/Toast";
import { useRouter } from "next/router";

export default function AdminRegionsPage() {
  const router = useRouter();
  const [region, setRegion] = useState("");
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await axios.post("/api/admin/region", { region });
    toast.success("Region added successfully!");
    setRegion("");
    setSaving(false);
  };

  const inputCls =
    "w-full border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150";
  const labelCls = "text-sm font-medium text-[#a1a1a6]";

  return (
    <div className="admin-page min-h-screen bg-[#141415] text-white px-4 py-8 sm:px-6 sm:py-10 font-sans">
      <div className="max-w-xl mx-auto">

        {/* Header */}
        <div className="flex items-center gap-4 mb-10 border-b border-white/10 pb-6">
          <button
            type="button"
            onClick={() => router.back()}
            className="admin-back w-10 h-10 flex items-center justify-center rounded-full glass-surface border border-white/10 hover:border-white/20 text-white hover:text-[#a1a1a6] transition-colors flex-shrink-0 "
          >
            <AiOutlineArrowLeft size={18} />
          </button>
          <div>
            <h1 className="text-3xl font-medium tracking-tight">Add region</h1>
            <p className="text-[#a1a1a6] text-sm mt-2">
              Create a new regional category
            </p>
          </div>
        </div>

        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="admin-panel glass-surface rounded-xl border border-white/10 p-5 sm:p-8 space-y-6 "
        >
          <div className="flex items-center gap-2">
            <h2 className="admin-section-title">
              Region details
            </h2>
          </div>

          <div className="space-y-1.5">
            <label className={labelCls}>Region Name</label>
            <input
              type="text"
              placeholder="India, US, Europe..."
              className={inputCls}
              value={region}
              onChange={(e) => setRegion(e.target.value)}
              required
            />
          </div>

          <div className="pt-4 border-t border-white/10">
            <button
              type="submit"
              disabled={saving}
              className="admin-primary-action flex items-center gap-2 bg-[#5a5a60] hover:bg-white/15 disabled:bg-zinc-800 disabled:opacity-50 px-8 py-3 rounded font-medium text-sm   transition-colors duration-150 "
            >
              {saving ? (
                <><Loader2 size={15} className="animate-spin" /> Saving...</>
              ) : (
                <><Save size={15} /> Add region</>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
