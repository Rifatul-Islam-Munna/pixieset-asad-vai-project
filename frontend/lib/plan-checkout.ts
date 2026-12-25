export type PlanCheckoutCustomer = {
  name: string;
  email: string;
  phone: string;
  address: {
    country: string;
    street: string;
    apartment: string;
    city: string;
    state: string;
    postalCode: string;
  };
};
