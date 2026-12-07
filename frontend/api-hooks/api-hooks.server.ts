"use server"


import type { BackendReadResult } from "../lib/backend-read-result";
import { customerFacingStorageMessage } from "@/lib/customer-facing-storage-message"
import { apiBaseUrl } from "@/lib/api-base-url"
import { BackendRequestError, fetchBackendJson } from "@/lib/backend-request"
import axios from "axios"
import { AxiosError } from "axios"
import { isRedirectError } from "next/dist/client/components/redirect-error"
import { cookies } from "next/headers"
import { redirect } from 'next/navigation'



export const getToken = async ()=>{
    const access_token = (await cookies()).get("access_token")?.value
  
    return {access_token}
}

const baseUrl = apiBaseUrl()

function parseAxiosError(error: AxiosError): { message: string, statusCode: number } {
  const res = error?.response?.data as { statusCode?: number; message?: unknown } | undefined;
  const statusCode = res?.statusCode ?? error?.response?.status ?? 500;

  let message = error.message || 'Something went wrong';

  const responseMessage = res?.message;
  if (typeof responseMessage === 'string') {
    message = responseMessage;
  } else if (responseMessage && typeof responseMessage === 'object' && 'message' in responseMessage) {
    const nested = (responseMessage as { message?: unknown }).message;
    if (Array.isArray(nested) && typeof nested[0] === 'string') message = nested[0];
    else if (typeof nested === 'string') message = nested;
  }

  return { message: customerFacingStorageMessage(message, "Something went wrong. Please try again."), statusCode };
}

export const PostRequestAxios = async <T>(
  url: string,
  payload: any,
  options?: { timeoutMs?: number },
) : Promise<[T | null, { message: string; statusCode: number } | null]> => {
    const {access_token} = await getToken()
    try{
        const {data} = await axios.post<T>(baseUrl + url, payload,{
            headers:{
                access_token:access_token,
            },
            timeout: Math.max(0, Number(options?.timeoutMs ?? 0)),
        })
        return [data,null];

    }catch(error ){
        if (axios.isAxiosError(error)) {
            if (error.status === 401) {
                throw redirect('/login')
                
                }
               
             const meg = parseAxiosError(error as any);
             

    return [null, meg]; 
        }
          if (isRedirectError(error)) throw error;
       
        return [null, null];
    }
}
export const PatchRequestAxios = async <TResponse, TPayload = unknown>(url: string, payload: TPayload) : Promise<[TResponse | null, { message: string; statusCode: number } | null]> => {
    const {access_token} = await getToken()
    try{
        const {data} = await axios.patch<TResponse>(`${baseUrl}${url}`, payload,{
            headers:{
                access_token:access_token,
            
            }
            
        })
       return [ data,null]

    }catch(error ){
        if (axios.isAxiosError(error)) {
            if (error.status === 401 || error.status === 403) {
                throw redirect('/login')
                
                }
               
             const meg = parseAxiosError(error as any);
             

        return [null, meg]; 
        }
        if (isRedirectError(error)) throw error;
       
       return [null, null];
    }
}
export const GetRequestAxios = async <T>(url: string, ) : Promise<[T | null, AxiosError | null]> => {
    try{
        const {data} = await axios.get(`${baseUrl}${url}`)
        return [data,null];

    }catch(error ){
        if (axios.isAxiosError(error)) {
            return [null, error]; 
        }
       
        return [null, null];
    }
}

export const GetRequestNormalResult = async <T>(url: string,revalidate=0,revalidateTags="stumaps"): Promise<BackendReadResult<T>> => {
    const { access_token } = await getToken();
    try {
      const data = await fetchBackendJson<T>(`${apiBaseUrl()}${url}`, {
        ...(access_token || revalidate === 0 ? { cache: "no-store" as const } : { next: { revalidate, tags: [revalidateTags] } }),
        headers: { access_token: access_token || '' },
      });
      return { ok: true, data };
    } catch (error) {
      if (isRedirectError(error)) throw error;
      if (error instanceof BackendRequestError && (error.statusCode === 401 || error.statusCode === 403)) {
        redirect('/login');
      }
      // Expected API outages should not be thrown across React's Server
      // Action boundary, where Next replaces the message with an RSC digest.
      const statusCode = error instanceof BackendRequestError ? error.statusCode : 503;
      const fallback = 'Service temporarily unavailable. Please try again.';
      return { ok: false, error: {
        statusCode,
        message: statusCode >= 500 ? fallback : customerFacingStorageMessage(
          error instanceof Error ? error.message : '', 'Request could not be completed. Please try again.',
        ),
      } };
    }
}

export const DeleteRequestAxios = async <T>(url: string): 
  Promise<[T | null, { message: string; statusCode: number } | null]> => {
    
    const { access_token } = await getToken();

    try {
        const { data } = await axios.delete<T>(`${baseUrl}${url}`, {
            headers: {
                access_token: access_token,
            },
        });

        return [data, null];

    } catch (error: any) {

        if (axios.isAxiosError(error)) {

            if (error.status === 401) {
                throw redirect('/login');
            }


            const meg = parseAxiosError(error as any);

            return [null, meg];
        }

        if (isRedirectError(error)) throw error;

        return [null, null];
    }
};
