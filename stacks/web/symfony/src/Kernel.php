<?php

declare(strict_types=1);

namespace App;

use Symfony\Bundle\FrameworkBundle\Kernel\MicroKernelTrait;
use Symfony\Component\HttpKernel\Kernel as BaseKernel;

/** The Symfony kernel: bundles from config/bundles.php, config/packages/*.yaml, config/services.yaml, config/routes.yaml. */
final class Kernel extends BaseKernel
{
    use MicroKernelTrait;
}
