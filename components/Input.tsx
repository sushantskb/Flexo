import React from "react";

interface InputProps {
  id: string;
  onChange: any;
  value: string;
  label: string;
  type?: string;
}
const Input: React.FC<InputProps> = ({ id, onChange, value, label, type }) => {
  return (
    <div className="relative">
      <input
        id={id}
        type={type || "text"}
        value={value}
        onChange={onChange}
        className="peer block w-full appearance-none rounded-xl border border-white/20 bg-white px-5 pb-2 pt-6 text-base font-semibold text-neutral-900 outline-none transition focus:border-fuchsia-400 focus:ring-2 focus:ring-fuchsia-400/30"
        placeholder=" "
      />
      <label
        htmlFor={id}
        className="absolute left-5 top-4 z-10 origin-[0] -translate-y-3 scale-75 transform text-base font-semibold text-neutral-500 duration-150 peer-placeholder-shown:translate-y-0 peer-placeholder-shown:scale-100 peer-focus:-translate-y-3 peer-focus:scale-75 peer-focus:text-fuchsia-700">
        {label}
      </label>
    </div>
  );
};

export default Input;
