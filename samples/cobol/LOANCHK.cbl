      *> ============================================================
      *> LOANCHK - Loan eligibility decision table
      *> Input  (stdin, one per line): credit score, monthly income,
      *>        monthly debt payments, requested loan amount
      *> Output (stdout): DECISION APPROVED|REVIEW|DENIED, REASON code
      *> ============================================================
       IDENTIFICATION DIVISION.
       PROGRAM-ID. LOANCHK.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01  WS-IN            PIC X(20).
       01  WS-SCORE         PIC 9(3)      VALUE 0.
       01  WS-INCOME        PIC 9(7)V99   VALUE 0.
       01  WS-DEBT          PIC 9(7)V99   VALUE 0.
       01  WS-AMOUNT        PIC 9(9)V99   VALUE 0.
       01  WS-DTI           PIC 9(3)V99   VALUE 0.
       01  WS-MAX-LOAN      PIC 9(11)V99  VALUE 0.
       01  WS-DECISION      PIC X(8)      VALUE SPACES.
       01  WS-REASON        PIC X(3)      VALUE SPACES.
       01  WS-DTI-OUT       PIC ZZ9.99.
       PROCEDURE DIVISION.
       MAIN-PARA.
           ACCEPT WS-IN
           COMPUTE WS-SCORE = FUNCTION NUMVAL(WS-IN)
           ACCEPT WS-IN
           COMPUTE WS-INCOME = FUNCTION NUMVAL(WS-IN)
           ACCEPT WS-IN
           COMPUTE WS-DEBT = FUNCTION NUMVAL(WS-IN)
           ACCEPT WS-IN
           COMPUTE WS-AMOUNT = FUNCTION NUMVAL(WS-IN)
           IF WS-INCOME = 0
               MOVE 999.99 TO WS-DTI
           ELSE
               COMPUTE WS-DTI ROUNDED = WS-DEBT * 100 / WS-INCOME
                   ON SIZE ERROR MOVE 999.99 TO WS-DTI
               END-COMPUTE
           END-IF
           COMPUTE WS-MAX-LOAN = WS-INCOME * 36
           EVALUATE TRUE
               WHEN WS-SCORE < 580
                   MOVE "DENIED" TO WS-DECISION
                   MOVE "R01" TO WS-REASON
               WHEN WS-DTI > 50
                   MOVE "DENIED" TO WS-DECISION
                   MOVE "R02" TO WS-REASON
               WHEN WS-AMOUNT > WS-MAX-LOAN
                   MOVE "DENIED" TO WS-DECISION
                   MOVE "R03" TO WS-REASON
               WHEN WS-SCORE >= 720 AND WS-DTI <= 36
                   MOVE "APPROVED" TO WS-DECISION
                   MOVE "A00" TO WS-REASON
               WHEN OTHER
                   MOVE "REVIEW" TO WS-DECISION
                   MOVE "M01" TO WS-REASON
           END-EVALUATE
           MOVE WS-DTI TO WS-DTI-OUT
           DISPLAY "DECISION " FUNCTION TRIM(WS-DECISION)
           DISPLAY "REASON " WS-REASON
           DISPLAY "DTI " FUNCTION TRIM(WS-DTI-OUT)
           STOP RUN.
