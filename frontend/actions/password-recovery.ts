"use server";

import { PostRequestAxios } from "@/api-hooks/api-hooks";

export const requestResetOtp = async (email: string) => {
  const [data, error] = await PostRequestAxios<{ message: string }>("/user/password-reset/request", { email });
  return { data, error };
};

export const verifyResetOtp = async (email: string, otp: string) => {
  const [data, error] = await PostRequestAxios<{ message: string }>("/user/password-reset/verify", { email, otp });
  return { data, error };
};

export const finishReset = async (email: string, otp: string, newValue: string) => {
  const payload: Record<string, string> = { email, otp, password: newValue };
  const [data, error] = await PostRequestAxios<{ message: string }>("/user/password-reset/complete", payload);
  return { data, error };
};
