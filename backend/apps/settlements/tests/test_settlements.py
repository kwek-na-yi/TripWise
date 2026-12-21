from decimal import Decimal

from rest_framework.test import APITestCase

from apps.core.testing import make_trip, make_user
from apps.notifications.models import Notification
from apps.settlements.models import PaymentConfirmation, Reimbursement
from apps.settlements.services import compute_balances

D = Decimal


class SettlementTests(APITestCase):
    def setUp(self):
        self.alice = make_user("alice@example.com", "Alice")
        self.bob = make_user("bob@example.com", "Bob")
        self.carol = make_user("carol@example.com", "Carol")
        self.trip = make_trip(self.alice, self.bob, self.carol, base="TWD")
        self.client.force_authenticate(self.alice)

    def expense(self, payer, amount, people, status="PAID", **extra):
        self.client.force_authenticate(payer)
        res = self.client.post(f"/api/trips/{self.trip.id}/expenses/", {
            "description": "Shared", "status": status, "amount": amount, "currency": "TWD", "payer": payer.id,
            "split_method": "EQUAL", "splits": [{"user": u.id} for u in people], **extra,
        }, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        return res.data

    def balances(self, as_user=None):
        self.client.force_authenticate(as_user or self.alice)
        res = self.client.get(f"/api/trips/{self.trip.id}/settlements/")
        self.assertEqual(res.status_code, 200)
        return res.data

    def pay(self, payer, recipient, amount, actor=None, method="CASH"):
        self.client.force_authenticate(actor or payer)
        return self.client.post(f"/api/trips/{self.trip.id}/reimbursements/", {"payer": payer.id, "recipient": recipient.id, "amount": amount, "method": method}, format="json")

    def test_only_paid_expenses_create_debts(self):
        self.expense(self.alice, "3000", [self.alice, self.bob, self.carol], status="PLANNED")
        self.expense(self.alice, "3000", [self.alice, self.bob, self.carol], status="PENDING")
        self.assertEqual(self.balances()["pairs"], [])
        self.expense(self.alice, "3000", [self.alice, self.bob, self.carol])
        pairs = self.balances()["pairs"]
        self.assertEqual(len(pairs), 2)
        self.assertTrue(all(p["creditor"]["id"] == self.alice.id and p["remaining"] == "1000.00" and p["status"] == "UNPAID" for p in pairs))

    def test_partial_reimbursement_flow_spec_example(self):
        # Bob owes Alice NT$1,000; returns NT$400; NT$600 remains; Alice confirms.
        self.expense(self.alice, "2000", [self.alice, self.bob])
        res = self.pay(self.bob, self.alice, "400")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(res.data["status"], "AWAITING_CONFIRMATION")
        self.assertTrue(Notification.objects.filter(user=self.alice, kind="REIMBURSEMENT_SUBMITTED").exists())
        pair = self.balances()["pairs"][0]
        self.assertEqual(pair["status"], "AWAITING_CONFIRMATION")
        self.assertEqual(pair["remaining"], "1000.00")
        self.assertEqual(pair["awaiting"], "400.00")
        self.assertEqual(pair["available_to_pay"], "600.00")

        # Only the recipient can confirm.
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{res.data['id']}/confirm/").status_code, 403)
        self.client.force_authenticate(self.alice)
        ok = self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{res.data['id']}/confirm/", {"note": "Got it"}, format="json")
        self.assertEqual(ok.status_code, 200)
        self.assertEqual(ok.data["status"], "CONFIRMED")
        self.assertEqual([h["action"] for h in ok.data["history"]], ["SUBMITTED", "CONFIRMED"])
        self.assertTrue(Notification.objects.filter(user=self.bob, kind="REIMBURSEMENT_CONFIRMED").exists())

        pair = self.balances()["pairs"][0]
        self.assertEqual(pair["remaining"], "600.00")
        self.assertEqual(pair["paid"], "400.00")
        self.assertEqual(pair["status"], "PARTIALLY_PAID")

        # Multiple partial payments until settled.
        r2 = self.pay(self.bob, self.alice, "600", method="E_WALLET")
        self.client.force_authenticate(self.alice)
        self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{r2.data['id']}/confirm/")
        pair = self.balances()["pairs"][0]
        self.assertEqual(pair["status"], "SETTLED")
        self.assertEqual(pair["remaining"], "0.00")
        self.assertTrue(r2.data["is_digital"])

    def test_overpayment_and_wrong_direction_blocked(self):
        self.expense(self.alice, "2000", [self.alice, self.bob])
        res = self.pay(self.bob, self.alice, "1000.01")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "overpayment")
        # Alice owes Bob nothing.
        res = self.pay(self.alice, self.bob, "10")
        self.assertEqual(res.data["error"]["code"], "nothing_owed")
        # Pending amounts are reserved — cannot pay the same debt twice.
        self.assertEqual(self.pay(self.bob, self.alice, "700").status_code, 201)
        self.assertEqual(self.pay(self.bob, self.alice, "301").data["error"]["code"], "overpayment")

    def test_reject_and_cancel(self):
        self.expense(self.alice, "2000", [self.alice, self.bob])
        r = self.pay(self.bob, self.alice, "500").data
        self.client.force_authenticate(self.alice)
        rej = self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{r['id']}/reject/", {"note": "Not received"}, format="json")
        self.assertEqual(rej.data["status"], "REJECTED")
        self.assertEqual(rej.data["rejection_reason"], "Not received")
        self.assertTrue(Notification.objects.filter(user=self.bob, kind="REIMBURSEMENT_REJECTED").exists())
        pair = self.balances()["pairs"][0]
        self.assertEqual(pair["status"], "REJECTED")
        self.assertEqual(pair["remaining"], "1000.00")
        # Cannot confirm a rejected one.
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{r['id']}/confirm/").status_code, 400)
        r2 = self.pay(self.bob, self.alice, "500").data
        self.client.force_authenticate(self.alice)
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{r2['id']}/cancel/").status_code, 403)
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{r2['id']}/cancel/").data["status"], "CANCELLED")

    def test_answered_payment_stops_asking_to_confirm(self):
        self.expense(self.alice, "300", [self.alice, self.bob, self.carol])
        outcomes = [
            ("confirm", self.alice, "You confirmed you received it."),
            ("reject", self.alice, "You said you haven't received it."),
            ("cancel", None, "Bob cancelled it, so there's nothing to confirm."),
        ]
        for action, actor, body in outcomes:
            with self.subTest(action=action):
                r = self.pay(self.bob, self.alice, "10").data
                notice = Notification.objects.get(user=self.alice, kind=Notification.Kind.REIMBURSEMENT_SUBMITTED, dedupe_key=f"reimbursement-submitted-{r['id']}")
                self.assertEqual((notice.body, notice.is_read), ("Confirm once you've received it.", False))
                self.client.force_authenticate(actor or self.bob)
                self.assertEqual(self.client.post(f"/api/trips/{self.trip.id}/reimbursements/{r['id']}/{action}/").status_code, 200)
                notice.refresh_from_db()
                self.assertEqual((notice.body, notice.is_read), (body, True))

    def test_recipient_can_record_cash_received(self):
        self.expense(self.alice, "2000", [self.alice, self.bob])
        res = self.pay(self.bob, self.alice, "1000", actor=self.alice)
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["status"], "CONFIRMED")
        self.assertEqual(self.balances()["pairs"][0]["status"], "SETTLED")
        self.assertEqual(PaymentConfirmation.objects.get(reimbursement_id=res.data["id"]).action, "RECORDED")

    def test_third_party_cannot_record(self):
        self.expense(self.alice, "2000", [self.alice, self.bob])
        res = self.pay(self.bob, self.alice, "100", actor=self.carol)
        self.assertEqual(res.status_code, 403)

    def test_pair_netting_and_member_summary(self):
        self.expense(self.alice, "3000", [self.alice, self.bob, self.carol])  # bob, carol owe alice 1000 each
        self.expense(self.bob, "900", [self.alice, self.bob, self.carol])  # alice, carol owe bob 300 each
        data = self.balances()
        pair_ab = next(p for p in data["pairs"] if {p["debtor"]["id"], p["creditor"]["id"]} == {self.alice.id, self.bob.id})
        self.assertEqual(pair_ab["debtor"]["id"], self.bob.id)
        self.assertEqual(pair_ab["remaining"], "700.00")
        members = {m["user"]["id"]: m for m in data["members"]}
        self.assertEqual(members[self.alice.id]["paid_for_group"], "3000.00")
        self.assertEqual(members[self.alice.id]["personal_share"], "1300.00")
        self.assertEqual(members[self.alice.id]["net"], "1700.00")
        self.assertEqual(sum(D(m["net"]) for m in data["members"]), D("0"))
        self.assertEqual(data["me"]["owed"], "1700.00")

    def test_settle_plan_lists_only_payments_the_app_accepts(self):
        # Bob owes Alice 1000; Carol owes Bob 1000. Net balances alone would say "Carol pays Alice",
        # but Carol owes Alice nothing, and the app (rightly) refuses that payment.
        self.expense(self.alice, "2000", [self.alice, self.bob])
        self.expense(self.bob, "2000", [self.bob, self.carol])
        self.assertEqual(self.pay(self.carol, self.alice, "1000").status_code, 400)

        plan = self.balances()["suggestions"]
        self.assertEqual({(s["from"]["id"], s["to"]["id"], s["amount"]) for s in plan}, {(self.bob.id, self.alice.id, "1000.00"), (self.carol.id, self.bob.id, "1000.00")})
        for s in plan:
            payer = {self.alice.id: self.alice, self.bob.id: self.bob, self.carol.id: self.carol}
            res = self.pay(payer[s["from"]["id"]], payer[s["to"]["id"]], s["amount"])
            self.assertEqual(res.status_code, 201, res.content)
        # Submitted payments awaiting confirmation drop out of the plan.
        self.assertEqual(self.balances()["suggestions"], [])

    def test_reimbursements_are_not_expenditure(self):
        self.expense(self.alice, "2000", [self.alice, self.bob])
        self.pay(self.bob, self.alice, "1000", actor=self.alice)
        from apps.expenses.models import Expense
        from django.db.models import Sum

        self.assertEqual(Expense.objects.filter(trip=self.trip).aggregate(t=Sum("base_amount"))["t"], D("2000.00"))

    def test_cannot_leave_with_open_balance(self):
        self.expense(self.alice, "2000", [self.alice, self.bob])
        self.client.force_authenticate(self.bob)
        res = self.client.delete(f"/api/trips/{self.trip.id}/members/{self.bob.id}/")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.data["error"]["code"], "open_balance")
        self.pay(self.bob, self.alice, "1000", actor=self.alice)
        self.client.force_authenticate(self.bob)
        self.assertEqual(self.client.delete(f"/api/trips/{self.trip.id}/members/{self.bob.id}/").status_code, 204)

    def test_outsider_blocked(self):
        out = make_user("out@example.com")
        self.client.force_authenticate(out)
        self.assertEqual(self.client.get(f"/api/trips/{self.trip.id}/settlements/").status_code, 404)
        self.assertEqual(self.client.get(f"/api/trips/{self.trip.id}/reimbursements/").status_code, 404)

    def test_compute_balances_ignores_foreign_rate_changes(self):
        self.expense(self.alice, "100", [self.alice, self.bob], currency="SGD", exchange_rate="24")
        b = compute_balances(self.trip)
        self.assertEqual(b.pairs[0].remaining, D("1200.00"))
        self.assertEqual(Reimbursement.objects.count(), 0)
