import { createContext, useContext } from "react";
export const UploadDraftScope = createContext("series:new");
export const useUploadDraftScope = () => useContext(UploadDraftScope);

export const UploadDraftReady = createContext(true);
export const useUploadDraftReady = () => useContext(UploadDraftReady);
