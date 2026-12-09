const idOf = value => String(value?._id ?? value ?? "");

export const matchingBillMembership = (bill, memberships = []) => {
  const id = idOf(bill?.membershipId);
  if (!id) return undefined;
  return memberships.find(member => idOf(member._id) === id &&
    (!bill.salonId || !member.salonId || idOf(member.salonId) === idOf(bill.salonId)));
};

export const billMembershipDetails = (bill, memberships = []) => {
  const saved = bill?.userMembership;
  const snapshot = saved && (!saved._id || idOf(saved._id) === idOf(bill.membershipId)) ? saved : undefined;
  const current = matchingBillMembership(bill, memberships);
  const embedded = matchingBillMembership(bill, bill?.customer?.activeMembership || []);
  return {
    _id: snapshot?._id ?? current?._id ?? embedded?._id ?? bill?.membershipId,
    name: snapshot?.name || current?.name || embedded?.name,
    amount: snapshot?.amount ?? current?.amount ?? embedded?.amount,
    // The customer embedded in an appointment can predate its debit. Never
    // guess a post-payment balance by subtracting from that embedded value.
    creditsLeft: snapshot?.creditsLeft ?? current?.creditsLeft,
    currentBalance: snapshot?.creditsLeft == null && current?.creditsLeft != null,
  };
};
