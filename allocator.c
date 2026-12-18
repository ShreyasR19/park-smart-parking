/* Parkwise 4x6 Smart Parking Allocator — classroom C example
   Build: gcc allocator.c -o allocator
   Run:   ./allocator (Windows: .\allocator.exe)
   The website adds the demo login, browser storage, IR controls and record log. */
#include <ctype.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#define ROWS 4
#define COLS 6
#define FREE 0
#define BUSY 1
typedef enum { CAR, BIKE, EV, ACCESSIBLE } VehicleType;
typedef enum { STANDARD, EV_CHARGER, ACCESSIBLE_BAY } BayType;
typedef struct { int occupied; char plate[20]; VehicleType vehicle; BayType type; } Bay;

static Bay lot[ROWS][COLS] = {
  {{1,"KA 05 M 9999",BIKE,STANDARD},{1,"MH 12 AB 1234",CAR,STANDARD},{1,"KA 03 EV 4321",EV,EV_CHARGER},{0,"",CAR,STANDARD},{0,"",CAR,STANDARD},{0,"",CAR,STANDARD}},
  {{1,"DL 01 C 5678",CAR,STANDARD},{1,"DL 10 CE 8888",CAR,STANDARD},{0,"",CAR,STANDARD},{0,"",ACCESSIBLE,ACCESSIBLE_BAY},{0,"",CAR,STANDARD},{0,"",CAR,STANDARD}},
  {{0,"",EV,EV_CHARGER},{0,"",EV,EV_CHARGER},{0,"",CAR,STANDARD},{0,"",CAR,STANDARD},{0,"",ACCESSIBLE,ACCESSIBLE_BAY},{0,"",CAR,STANDARD}},
  {{0,"",ACCESSIBLE,ACCESSIBLE_BAY},{0,"",CAR,STANDARD},{0,"",CAR,STANDARD},{0,"",CAR,STANDARD},{0,"",EV,EV_CHARGER},{0,"",CAR,STANDARD}}
};

static int valid_plate(char *plate) {
  char clean[20]; int n=0;
  for (int i=0; plate[i]; i++) if (!isspace((unsigned char)plate[i]) && plate[i]!='-') {
    if (n >= 19) return 0; clean[n++]=(char)toupper((unsigned char)plate[i]);
  }
  clean[n]='\0';
  if (n<9 || n>11 || !isalpha((unsigned char)clean[0]) || !isalpha((unsigned char)clean[1]) ||
      !isdigit((unsigned char)clean[2]) || !isdigit((unsigned char)clean[3])) return 0;
  int letters=n-8; if (letters<1 || letters>3) return 0;
  for(int i=4;i<4+letters;i++) if(!isalpha((unsigned char)clean[i])) return 0;
  for(int i=4+letters;i<n;i++) if(!isdigit((unsigned char)clean[i])) return 0;
  int k=0; for(int i=0;plate[i];i++) if(plate[i]!=' '&&plate[i]!='-') clean[k++]=(char)toupper((unsigned char)plate[i]);
  clean[k]='\0';
  /* Store a readable normalized version in the caller's buffer. */
  sprintf(plate,"%.2s %.2s %.*s %s",clean,clean+2,letters,clean+4,clean+4+letters);
  return 1;
}
static int matches(Bay b, VehicleType v) {
  if(v==EV) return b.type==EV_CHARGER;
  if(v==ACCESSIBLE) return b.type==ACCESSIBLE_BAY;
  return b.type==STANDARD;
}

int main(void) {
  char plate[64]; int kind,bestR=-1,bestC=-1,bestD=999,occupied=0;
  const double base=20.0,perHour=10.0,evPerHour=10.0,surge=1.5;
  puts("PARKWISE · 4x6 SMART PARKING ALLOCATOR");
  printf("Vehicle registration number (example DL 10 CE 8888): ");
  if(!fgets(plate,sizeof plate,stdin)||!valid_plate(plate)){puts("Invalid Indian registration format.");return 1;}
  printf("Vehicle: 1 Car, 2 Bike, 3 EV + charger, 4 Accessible permit: ");
  if(scanf("%d",&kind)!=1||kind<1||kind>4){puts("Choose 1-4.");return 1;}
  VehicleType v=(VehicleType)(kind-1);
  for(int r=0;r<ROWS;r++)for(int c=0;c<COLS;c++){
    Bay b=lot[r][c];if(b.occupied)occupied++;
    int d=r+c;
    if(!b.occupied&&matches(b,v)&&d<bestD){bestR=r;bestC=c;bestD=d;}
  }
  if(bestR<0){puts("No suitable vacant space is available.");return 0;}
  lot[bestR][bestC].occupied=BUSY;strcpy(lot[bestR][bestC].plate,plate);lot[bestR][bestC].vehicle=v;
  printf("\nENTRY IR TRIGGERED · Ticket #%d\n",1015+occupied-5);
  printf("Assigned bay: %c%d [%d][%d] - distance %d\n",'A'+bestR,bestC+1,bestR,bestC,bestD);
  int ch; while((ch=getchar())!='\n'&&ch!=EOF){}
  time_t entryTime=time(NULL);
  puts("Parking timer started. Leave this program open while parked.");
  puts("Press Enter when the vehicle reaches the exit to trigger Exit IR...");
  (void)getchar();
  time_t exitTime=time(NULL);
  long elapsed=(long)difftime(exitTime,entryTime);
  int billableHours=(int)((elapsed+3599)/3600);
  if(billableHours<1)billableHours=1;
  int hoursElapsed=(int)(elapsed/3600),minutesElapsed=(int)((elapsed%3600)/60),secondsElapsed=(int)(elapsed%60);
  int busyAfter=occupied+1;
  double multiplier=((double)busyAfter/24.0)>0.80?surge:1.0;
  double extra=(billableHours-1)*perHour;
  double evFee=v==EV?billableHours*evPerHour:0.0;
  double total=(base+extra+evFee)*multiplier;
  printf("\nEXIT IR TRIGGERED · Actual stay: %dh %02dm %02ds\n",hoursElapsed,minutesElapsed,secondsElapsed);
  printf("Billable time: %d hour%s (each started hour is billed)\n",billableHours,billableHours==1?"":"s");
  printf("Final fee: Rs %.2f (first hour Rs %.2f, extra time Rs %.2f, EV charging Rs %.2f, rate %.1fx)\n",total,base,extra,evFee,multiplier);
  puts("Demo only: the C program measures elapsed time while this process remains open.");
  return 0;
}
