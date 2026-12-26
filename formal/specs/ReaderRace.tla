----------------------------- MODULE ReaderRace -----------------------------
(* The reading page loads a sutta asynchronously (web/src/pages/reader.tsx).
   The reader can choose another sutta before the first answer arrives, and
   answers may come back in any order.

   GUARD = FALSE : old design, every answer replaces the text.
   GUARD = TRUE  : only the latest request's answer is rendered.             *)
EXTENDS Naturals

CONSTANT GUARD

Suttas == {"a", "b"}
MaxReq == 2

VARIABLES chosen, shown, req, inflight
vars == <<chosen, shown, req, inflight>>

\* chosen: the sutta selected last; shown: the text on screen;
\* req: number of the latest request; inflight: pairs <<sutta, number>>.
Init == /\ chosen = "a"
        /\ shown = "a"
        /\ req = 0
        /\ inflight = {}

Choose(s) == /\ s # chosen
            /\ req < MaxReq
            /\ req' = req + 1
            /\ chosen' = s
            /\ inflight' = inflight \cup {<<s, req + 1>>}
            /\ UNCHANGED shown

Respond(s, n) == /\ <<s, n>> \in inflight
                /\ inflight' = inflight \ {<<s, n>>}
                /\ shown' = (IF (GUARD /\ (n # req)) THEN shown ELSE s)
                /\ UNCHANGED <<chosen, req>>

Next == \/ \E s \in Suttas : Choose(s)
        \/ \E s \in Suttas : \E n \in 1..req : Respond(s, n)
        \/ (req = MaxReq /\ inflight = {} /\ UNCHANGED vars)

Spec == Init /\ [][Next]_vars

\* After all requests have answered, the screen shows the latest choice.
Settled == inflight = {} => shown = chosen
=============================================================================
