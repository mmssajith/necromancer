      *> ============================================================
      *> INTEREST - Compound interest calculator (circa 1987 style)
      *> Input  (stdin, one per line): principal, annual rate %, years
      *> Output (stdout): final balance, total interest
      *> Interest is compounded yearly and ROUNDED (half-up) each year.
      *> ============================================================
       IDENTIFICATION DIVISION.
       PROGRAM-ID. INTEREST.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01  WS-IN            PIC X(20).
       01  WS-PRINCIPAL     PIC 9(9)V99   VALUE 0.
       01  WS-RATE          PIC 9(2)V9(4) VALUE 0.
       01  WS-YEARS         PIC 9(2)      VALUE 0.
       01  WS-BALANCE       PIC 9(11)V99  VALUE 0.
       01  WS-YEAR-INT      PIC 9(11)V99  VALUE 0.
       01  WS-TOTAL-INT     PIC 9(11)V99  VALUE 0.
       01  WS-I             PIC 9(2)      VALUE 0.
       01  WS-OUT           PIC Z(10)9.99.
       PROCEDURE DIVISION.
       MAIN-PARA.
           ACCEPT WS-IN
           COMPUTE WS-PRINCIPAL = FUNCTION NUMVAL(WS-IN)
           ACCEPT WS-IN
           COMPUTE WS-RATE = FUNCTION NUMVAL(WS-IN)
           ACCEPT WS-IN
           COMPUTE WS-YEARS = FUNCTION NUMVAL(WS-IN)
           MOVE WS-PRINCIPAL TO WS-BALANCE
           PERFORM VARYING WS-I FROM 1 BY 1 UNTIL WS-I > WS-YEARS
               COMPUTE WS-YEAR-INT ROUNDED =
                   WS-BALANCE * WS-RATE / 100
               ADD WS-YEAR-INT TO WS-BALANCE
               ADD WS-YEAR-INT TO WS-TOTAL-INT
           END-PERFORM
           MOVE WS-BALANCE TO WS-OUT
           DISPLAY "BALANCE " FUNCTION TRIM(WS-OUT)
           MOVE WS-TOTAL-INT TO WS-OUT
           DISPLAY "INTEREST " FUNCTION TRIM(WS-OUT)
           STOP RUN.
