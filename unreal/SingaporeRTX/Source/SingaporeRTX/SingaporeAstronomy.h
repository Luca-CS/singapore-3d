#pragma once

#include "CoreMinimal.h"

/**
 * Position de la lune, précision d'environ 0,3° (formules simplifiées de l'Astronomical Almanac).
 * Suffisant pour placer la lune et sa lumière dans le ciel de Singapour (SPEC §3 : « la vraie lune »).
 */
namespace SingaporeAstronomy
{
	struct FMoonState
	{
		double AltitudeDeg = 0.0;   // hauteur au-dessus de l'horizon
		double AzimuthDeg = 0.0;    // depuis le nord, sens horaire
		double Illumination = 0.0;  // fraction éclairée du disque, 0 (nouvelle lune) à 1 (pleine lune)
	};

	/** Jours depuis J2000.0 pour une date locale et une heure locale décimale dans le fuseau donné. */
	inline double DaysSinceJ2000(int32 Year, int32 Month, int32 Day, double LocalHours, double TimeZoneHours)
	{
		const FDateTime Midnight(Year, Month, Day);
		return Midnight.GetJulianDay() - 0.5 + (LocalHours - TimeZoneHours) / 24.0 - 2451545.0;
	}

	/** Heure sidérale locale en degrés. */
	inline double LocalSiderealDeg(double D, double LongitudeDeg)
	{
		return FMath::Fmod(280.16 + 360.9856235 * D + LongitudeDeg, 360.0);
	}

	inline FMoonState ComputeMoon(double D, double LatitudeDeg, double LongitudeDeg)
	{
		const double Rad = UE_DOUBLE_PI / 180.0;

		// Lune : longitude moyenne, anomalie moyenne, argument de latitude.
		const double L = 218.316 + 13.176396 * D;
		const double M = 134.963 + 13.064993 * D;
		const double F = 93.272 + 13.229350 * D;
		const double Lambda = (L + 6.289 * FMath::Sin(M * Rad)) * Rad; // longitude écliptique
		const double Beta = 5.128 * FMath::Sin(F * Rad) * Rad;          // latitude écliptique
		const double Eps = 23.4397 * Rad;                                // obliquité

		const double RA = FMath::Atan2(FMath::Sin(Lambda) * FMath::Cos(Eps) - FMath::Tan(Beta) * FMath::Sin(Eps), FMath::Cos(Lambda));
		const double Dec = FMath::Asin(FMath::Sin(Beta) * FMath::Cos(Eps) + FMath::Cos(Beta) * FMath::Sin(Eps) * FMath::Sin(Lambda));

		const double H = LocalSiderealDeg(D, LongitudeDeg) * Rad - RA; // angle horaire
		const double Phi = LatitudeDeg * Rad;
		const double Alt = FMath::Asin(FMath::Sin(Phi) * FMath::Sin(Dec) + FMath::Cos(Phi) * FMath::Cos(Dec) * FMath::Cos(H));
		// Azimut compté depuis le sud vers l'ouest, ramené au nord.
		const double AzSouth = FMath::Atan2(FMath::Sin(H), FMath::Cos(H) * FMath::Sin(Phi) - FMath::Tan(Dec) * FMath::Cos(Phi));

		// Phase : élongation entre la lune et le soleil.
		const double G = (357.528 + 0.9856003 * D) * Rad;
		const double SunLambda = (280.46 + 0.9856474 * D + 1.915 * FMath::Sin(G) + 0.020 * FMath::Sin(2.0 * G)) * Rad;
		const double CosElongation = FMath::Cos(Beta) * FMath::Cos(Lambda - SunLambda);

		FMoonState State;
		State.AltitudeDeg = Alt / Rad;
		State.AzimuthDeg = FMath::Fmod(AzSouth / Rad + 180.0 + 360.0, 360.0);
		State.Illumination = (1.0 - CosElongation) * 0.5;
		return State;
	}
}
