import React from "react";

interface InputProps {
  id: string;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
  value: string;
  label: string;
  type?: string;
}

const Input: React.FC<InputProps> = ({ id, onChange, value, label, type = "text" }) => (
  <div className="space-y-2">
    <label htmlFor={id} className="block text-sm font-medium text-[#a1a1a6]">{label}</label>
    <input
      id={id}
      type={type}
      value={value}
      onChange={onChange}
      className="w-full rounded-[10px] border border-white/10 glass-inset px-4 py-3 text-sm text-[#ededed] outline-none transition-colors duration-150 placeholder:text-[#85858b] focus:border-[#d571a8] focus:ring-2 focus:ring-[#d571a8]/15"
    />
  </div>
);

export default Input;
