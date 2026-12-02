      *> ============================================================
      *> PAYROLL - Weekly gross-to-net pay calculator
      *> Input  (stdin, one per line): hours worked, hourly rate
      *> Rules: hours over 40 paid at 1.5x.
      *>        Tax: first 500.00 at 0%, next 1000.00 at 10%,
      *>             remainder at 20%. All money ROUNDED half-up.
      *> Output (stdout): gross, tax, net
      *> ============================================================
       IDENTIFICATION DIVISION.
       PROGRAM-ID. PAYROLL.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01  WS-IN            PIC X(20).
       01  WS-HOURS         PIC 9(3)V99   VALUE 0.
       01  WS-RATE          PIC 9(4)V99   VALUE 0.
       01  WS-REG-HOURS     PIC 9(3)V99   VALUE 0.
       01  WS-OT-HOURS      PIC 9(3)V99   VALUE 0.
       01  WS-GROSS         PIC 9(7)V99   VALUE 0.
       01  WS-TAX           PIC 9(7)V99   VALUE 0.
       01  WS-NET           PIC 9(7)V99   VALUE 0.
       01  WS-OUT           PIC Z(6)9.99.
       PROCEDURE DIVISION.
       MAIN-PARA.
           ACCEPT WS-IN
           COMPUTE WS-HOURS = FUNCTION NUMVAL(WS-IN)
           ACCEPT WS-IN
           COMPUTE WS-RATE = FUNCTION NUMVAL(WS-IN)
           IF WS-HOURS > 40
               MOVE 40 TO WS-REG-HOURS
               COMPUTE WS-OT-HOURS = WS-HOURS - 40
           ELSE
               MOVE WS-HOURS TO WS-REG-HOURS
               MOVE 0 TO WS-OT-HOURS
           END-IF
           COMPUTE WS-GROSS ROUNDED =
               (WS-REG-HOURS * WS-RATE) +
               (WS-OT-HOURS * WS-RATE * 1.5)
           EVALUATE TRUE
               WHEN WS-GROSS <= 500
                   MOVE 0 TO WS-TAX
               WHEN WS-GROSS <= 1500
                   COMPUTE WS-TAX ROUNDED = (WS-GROSS - 500) * 0.10
               WHEN OTHER
                   COMPUTE WS-TAX ROUNDED =
                       100 + (WS-GROSS - 1500) * 0.20
           END-EVALUATE
           COMPUTE WS-NET = WS-GROSS - WS-TAX
           MOVE WS-GROSS TO WS-OUT
           DISPLAY "GROSS " FUNCTION TRIM(WS-OUT)
           MOVE WS-TAX TO WS-OUT
           DISPLAY "TAX " FUNCTION TRIM(WS-OUT)
           MOVE WS-NET TO WS-OUT
           DISPLAY "NET " FUNCTION TRIM(WS-OUT)
           STOP RUN.
