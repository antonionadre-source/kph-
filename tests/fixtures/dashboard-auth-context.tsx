/** Controlled context for the local login lifecycle regression; never a provider. */
import {createContext,useContext} from 'react';
export const RegressionAuthContext=createContext<any>(null);
export const useAuth=()=>useContext(RegressionAuthContext);
export const useOptionalAuth=useAuth;
