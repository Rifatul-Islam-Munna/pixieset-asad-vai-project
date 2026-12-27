import { BadRequestException } from '@nestjs/common';
import { isEmail } from 'class-validator';

export type PlanCheckoutCustomer = {
  customerType: 'individual' | 'business';
  name: string;
  email: string;
  invoiceEmail: string;
  phone: string;
  business?: {
    companyName: string;
    vatNumber: string;
    taxOffice: string;
    businessActivity: string;
  };
  address: {
    country: string;
    street: string;
    apartment: string;
    city: string;
    state: string;
    postalCode: string;
  };
};

export function normalizePlanCheckoutCustomer(value: unknown): PlanCheckoutCustomer {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new BadRequestException('Enter your contact and billing details');
  }
  const input = value as Record<string, unknown>;
  const address = input.address && typeof input.address === 'object' && !Array.isArray(input.address)
    ? input.address as Record<string, unknown>
    : {};
  const text = (source: Record<string, unknown>, key: string, label: string, max: number, required = true) => {
    const raw = source[key];
    if (raw != null && typeof raw !== 'string') throw new BadRequestException(`Enter a valid ${label}`);
    const result = typeof raw === 'string' ? raw.trim() : '';
    if ((required && !result) || result.length > max) throw new BadRequestException(`Enter a valid ${label}`);
    return result;
  };
  const customerType = input.customerType ?? 'individual';
  if (customerType !== 'individual' && customerType !== 'business') {
    throw new BadRequestException('Choose Individual or Business');
  }
  const email = text(input, 'email', 'email address', 240).toLowerCase();
  if (!isEmail(email)) throw new BadRequestException('Enter a valid email address');
  const invoiceEmail = text(input, 'invoiceEmail', 'invoice email address', 240, false).toLowerCase() || email;
  if (!isEmail(invoiceEmail)) throw new BadRequestException('Enter a valid invoice email address');
  const phone = text(input, 'phone', 'phone number', 40);
  if (!/^[+\d\s().-]+$/.test(phone) || phone.replace(/\D/g, '').length < 5) {
    throw new BadRequestException('Enter a valid phone number');
  }
  let business: PlanCheckoutCustomer['business'];
  if (customerType === 'business') {
    if (!input.business || typeof input.business !== 'object' || Array.isArray(input.business)) {
      throw new BadRequestException('Enter your business billing details');
    }
    const details = input.business as Record<string, unknown>;
    const vatNumber = text(details, 'vatNumber', 'VAT / tax number', 32).replace(/\s/g, '').toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9./-]{1,31}$/.test(vatNumber) || !/\d/.test(vatNumber)) {
      throw new BadRequestException('Enter a valid VAT / tax number');
    }
    business = {
      companyName: text(details, 'companyName', 'company / business name', 200),
      vatNumber,
      taxOffice: text(details, 'taxOffice', 'tax office', 160, false),
      businessActivity: text(details, 'businessActivity', 'business activity', 200, false),
    };
  }
  return {
    customerType,
    name: text(input, 'name', 'full name', 160),
    email,
    invoiceEmail,
    phone,
    ...(business ? { business } : {}),
    address: {
      country: text(address, 'country', 'country', 100),
      street: text(address, 'street', 'street address', 240),
      apartment: text(address, 'apartment', 'apartment or suite', 160, false),
      city: text(address, 'city', 'city', 120),
      state: text(address, 'state', 'state or region', 120, false),
      postalCode: text(address, 'postalCode', 'postal code', 32, false),
    },
  };
}
