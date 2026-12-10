/**
 * What the fake provider normally returns, and the ways its shape can change without
 * warning. All values are made up.
 */
export const customer = {
  id: 101,
  name: "Ravi",
  email: "ravi@example.com",
  address: { city: "Hyderabad", postcode: "500001" },
  tags: ["trial"],
};

const { email: _email, ...withoutEmail } = customer;
const { name, ...withoutName } = customer;

export const changedCustomers = {
  missingField: withoutEmail,
  renamedField: { ...withoutName, full_name: name },
  changedType: { ...customer, id: String(customer.id) },
  changedNesting: { ...customer, address: "Hyderabad 500001" },
  changedArray: { ...customer, tags: [{ label: "trial" }] },
};
