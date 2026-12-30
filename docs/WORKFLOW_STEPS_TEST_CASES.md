# Workflow steps 1–9: test cases

Automated tests: `test_workflow_steps.py`, `test_launch_blockers.py` and `test_role_workflows.py` in
`backend/tests`, and `workflowSteps.test.tsx` and `roleWorkflows.test.tsx` in `frontend/src/test`.

```powershell
cd backend
$env:USE_SQLITE="true"; $env:CHANNEL_INMEMORY="true"
pytest                                      # everything
pytest tests/test_workflow_steps.py -k step6   # one step

cd ..\frontend
npm test
npm run build
```

## Manual walk with the demo accounts

Run `python manage.py migrate`, `seed_data` and `seed_mechanic_colleague` first.

| # | Who | Do | Expect |
|---|-----|----|--------|
| 1.1 | Mechanic | Reject a request with a reason | Customer sees **Choose another mechanic**; same vehicle and issue are filled in |
| 1.2 | – | Leave a request unanswered for 20 minutes | It becomes **Timed out**; accepting it fails |
| 2.1 | Customer | Cancel after accept | A reason is required; ₹99 + taxes is billed |
| 2.2 | Mechanic | Cancel after accept | A reason is required; customer is charged nothing |
| 2.3 | Customer | Cancel after the vehicle is picked up | Job goes to return first, then **Cancelled** |
| 3.1 | Customer | Reach the confirm step of a pickup booking | Pickup km, pickup fee and advance are shown |
| 4.1 | Customer | Choose **Do later** for every job | Inspection bill appears; repairs do not start |
| 4.2 | Customer | Pay that bill | Visit closes; pickup job continues to return |
| 4.3 | Customer | Mix Do now and Do later | Normal repair path |
| 5.1 | Mechanic | Raise a sent bill or add an item | Customer cannot pay until **Accept bill** |
| 5.2 | Mechanic | Lower a sent bill | Customer is told; payment stays open |
| 6.1 | Mechanic | Reject a job whose advance was confirmed | **Advance refund** card on both sides |
| 6.2 | Mechanic, customer | **I have sent**, then **I received** | Refund shows as confirmed |
| 6.3 | Customer | After the workshop says it was sent, tap **I did not receive it** | Refund goes back to the workshop; workshop and admin are alerted |
| 6.4 | – | Leave a refund unsent for 24 hours | Workshop and admin get **Refund overdue** |
| 6.5 | Admin | **Disputes** → Open advance refunds → **Refund the customer** | Refund closes; customer and workshop are told |
| 7.1 | Customer | **I have paid**; the workshop does nothing for 60 minutes | Dispute appears under Admin → **Disputes** |
| 7.2 | Admin | **Payment received** | Booking moves to paid (a visit then closes) |
| 7.3 | Admin | **Not received** with a reason | Both sides are told; customer can pay again |
| 8.1 | Mechanic or colleague | Try to finish pickup without proof | The next-step button is hidden until the OTP is verified |
| 8.2 | Runner | 2 photos, odometer, fuel, customer's OTP | Vehicle can be marked picked up |
| 8.3 | Runner | Enter 5 wrong OTPs | Locked until a new OTP is sent |
| 8.4 | Runner | Return the vehicle | The same proof is needed again |
| 9.1 | Everyone | Tap each alert in the bell menu | It opens the page where that person must act |
| 10.1 | Mechanic | Send the first bill with extra labour | Customer must accept it before paying |
| 10.2 | Colleague | Do the pickup, then the return of the same booking | Both runs can be accepted |
| 10.3 | Colleague | Open a run before and after accepting | Phone shows only after accepting; the booking closes to them after the run |
| 10.4 | Customer | Open a photo's address without signing in | Refused |
| 10.5 | Customer, mechanic | Chat with text, photo, video, PDF, voice | Arrives live; an alert if the other person is elsewhere |
| 11.1 | Colleague | Open a run before accepting it | At least ₹50 is shown; the phone is not |
| 11.2 | Customer | Pay the advance after the mechanic accepts | The button is there, and disappears once the advance is confirmed |
| 11.3 | Customer | Cancel after accept without an advance, then look at the booking | ₹99 due with a Pay cancellation charge button |
| 11.4 | Mechanic | Keep the dashboard open while a customer sends a request | It appears at the top within 15 seconds; Accept opens the job |
| 11.5 | Mechanic | Close the app for 30 minutes, then search as a customer | The mechanic is not listed until the app is opened again |

`scripts/start-dev.ps1` opens a **booking timers** window that checks every 60 seconds, so 1.2, 6.4
and 7.1 happen without anyone opening a page. To see 1.2 and 7.1 quickly, set
`BOOKING_REQUEST_TIMEOUT_MINUTES=1` or `PAYMENT_CONFIRM_TIMEOUT_MINUTES=1` in `backend/.env` and
start the app again. The shortest value for 6.4 is `REFUND_OVERDUE_HOURS=1`.
